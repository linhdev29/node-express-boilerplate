const httpStatus = require('http-status');
const pick = require('../utils/pick');
const ApiError = require('../utils/ApiError');
const catchAsync = require('../utils/catchAsync');
const { userService } = require('../services');

const createUser = catchAsync(async (req, res) => {
  const user = await userService.createUser(req.body);
  res.status(httpStatus.CREATED).send(user);
});

const getUsers = catchAsync(async (req, res) => {
  const filter = pick(req.query, ['name', 'role']);
  const options = pick(req.query, ['sortBy', 'limit', 'page']);
  const result = await userService.queryUsers(filter, options);
  res.send(result);
});

const getUser = catchAsync(async (req, res) => {
  const user = await userService.getUserById(req.params.userId);
  if (!user) {
    throw new ApiError(httpStatus.NOT_FOUND, 'User not found');
  }
  res.send(user);
});

const updateUser = catchAsync(async (req, res) => {
  const { currentPassword, ...updateBody } = req.body;
  const isSelf = req.user._id.equals(req.params.userId);
  // compare as the user model stores it, so that sending the unchanged email does not need the password
  const isEmailChange = updateBody.email && updateBody.email.trim().toLowerCase() !== req.user.email;
  if (isSelf && !isEmailChange) {
    // writing it anyway could undo an email change made by another request since req.user was read
    delete updateBody.email;
  }
  let requiredState;
  if (isSelf && (updateBody.password || isEmailChange)) {
    if (!currentPassword || !(await req.user.isPasswordMatch(currentPassword))) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Current password is missing or incorrect');
    }
    // the update must fail if the password that was just checked is no longer the current one
    requiredState = { email: req.user.email, tokenVersion: req.user.tokenVersion };
  }
  const user = await userService.updateUserById(req.params.userId, updateBody, requiredState);
  res.send(user);
});

const deleteUser = catchAsync(async (req, res) => {
  await userService.deleteUserById(req.params.userId);
  res.status(httpStatus.NO_CONTENT).send();
});

module.exports = {
  createUser,
  getUsers,
  getUser,
  updateUser,
  deleteUser,
};
