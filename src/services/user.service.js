const httpStatus = require('http-status');
const mongoose = require('mongoose');
const { User, Token } = require('../models');
const ApiError = require('../utils/ApiError');
const { tokenTypes } = require('../config/tokens');

/**
 * Convert the duplicate key error of the unique email index, which concurrent requests can still hit after the
 * isEmailTaken check. Any other error is returned as it is
 * @param {Error} error
 * @returns {Error}
 */
const convertDuplicateEmailError = (error) => {
  if (error.code === 11000 && error.keyPattern && error.keyPattern.email) {
    return new ApiError(httpStatus.BAD_REQUEST, 'Email already taken');
  }
  return error;
};

/**
 * Create a user
 * @param {Object} userBody
 * @returns {Promise<User>}
 */
const createUser = async (userBody) => {
  if (await User.isEmailTaken(userBody.email)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Email already taken');
  }
  try {
    return await User.create(userBody);
  } catch (error) {
    throw convertDuplicateEmailError(error);
  }
};

/**
 * Query for users
 * @param {Object} filter - Mongo filter
 * @param {Object} options - Query options
 * @param {string} [options.sortBy] - Sort option in the format: sortField:(desc|asc)
 * @param {number} [options.limit] - Maximum number of results per page (default = 10)
 * @param {number} [options.page] - Current page (default = 1)
 * @returns {Promise<QueryResult>}
 */
const queryUsers = async (filter, options) => {
  const users = await User.paginate(filter, options);
  return users;
};

/**
 * Get user by id
 * @param {ObjectId} id
 * @returns {Promise<User>}
 */
const getUserById = async (id) => {
  return User.findById(id);
};

/**
 * Get user by email
 * @param {string} email
 * @returns {Promise<User>}
 */
const getUserByEmail = async (email) => {
  return User.findOne({ email });
};

/**
 * Update user by id. Changing the password or the email also revokes the tokens that this makes unsafe
 * @param {ObjectId} userId
 * @param {Object} updateBody
 * @param {Object} [requiredState] - Only update if the user still has this email and tokenVersion when saving
 * @param {string} requiredState.email
 * @param {number} requiredState.tokenVersion
 * @returns {Promise<User>}
 */
const updateUserById = async (userId, updateBody, requiredState) => {
  const user = await getUserById(userId);
  if (!user) {
    throw new ApiError(httpStatus.NOT_FOUND, 'User not found');
  }
  if (requiredState) {
    if (user.email !== requiredState.email || user.tokenVersion !== requiredState.tokenVersion) {
      throw new ApiError(httpStatus.CONFLICT, 'User has changed');
    }
    // the save itself is always conditional on tokenVersion, see the user model
    user.$where = { email: requiredState.email };
  }
  if (updateBody.email && (await User.isEmailTaken(updateBody.email, userId))) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Email already taken');
  }
  Object.assign(user, updateBody);
  const isPasswordChanged = user.isModified('password');
  const isEmailChanged = user.isModified('email');
  if (isEmailChanged) {
    user.isEmailVerified = false;
    // write it even if it was already false: the old email may have been verified since the user was read
    user.markModified('isEmailVerified');
  }
  try {
    await user.save();
  } catch (error) {
    if (error instanceof mongoose.Error.DocumentNotFoundError) {
      // the user was changed or deleted since it was read: start over from the current state
      return updateUserById(userId, updateBody, requiredState);
    }
    throw convertDuplicateEmailError(error);
  }

  const revokedTypes = [];
  if (isPasswordChanged) {
    revokedTypes.push(tokenTypes.REFRESH, tokenTypes.RESET_PASSWORD);
  }
  if (isEmailChanged) {
    // these were mailed to the old address
    revokedTypes.push(tokenTypes.VERIFY_EMAIL, tokenTypes.RESET_PASSWORD);
  }
  if (revokedTypes.length) {
    await Token.deleteMany({ user: user._id, type: { $in: revokedTypes } });
  }
  return user;
};

/**
 * Mark an email as verified, unless the user has changed it in the meantime
 * @param {ObjectId} userId
 * @param {string} email
 * @returns {Promise<boolean>} Whether the user still has this email
 */
const markEmailVerified = async (userId, email) => {
  const result = await User.updateOne({ _id: userId, email }, { isEmailVerified: true });
  return result.n === 1;
};

/**
 * Delete user by id, together with all of their tokens
 * @param {ObjectId} userId
 * @returns {Promise<User>}
 */
const deleteUserById = async (userId) => {
  const user = await getUserById(userId);
  if (!user) {
    throw new ApiError(httpStatus.NOT_FOUND, 'User not found');
  }
  await user.remove();
  await Token.deleteMany({ user: user._id });
  return user;
};

module.exports = {
  createUser,
  queryUsers,
  getUserById,
  getUserByEmail,
  updateUserById,
  markEmailVerified,
  deleteUserById,
};
