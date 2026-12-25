const mongoose = require('mongoose');
const { toJSON } = require('./plugins');
const { tokenTypes } = require('../config/tokens');

const tokenSchema = mongoose.Schema(
  {
    // SHA-256 hash of the token, see token.service
    token: {
      type: String,
      required: true,
      index: true,
    },
    user: {
      type: mongoose.SchemaTypes.ObjectId,
      ref: 'User',
      required: true,
    },
    type: {
      type: String,
      enum: [tokenTypes.REFRESH, tokenTypes.RESET_PASSWORD, tokenTypes.VERIFY_EMAIL],
      required: true,
    },
    expires: {
      type: Date,
      required: true,
    },
    blacklisted: {
      type: Boolean,
      default: false,
    },
    // refresh and reset password tokens: the user's tokenVersion when the token was issued
    tokenVersion: {
      type: Number,
      default: 0,
    },
    // verify email and reset password tokens: the address the token was issued for
    email: {
      type: String,
    },
  },
  {
    timestamps: true,
  }
);

// let MongoDB remove tokens once they expire
tokenSchema.index({ expires: 1 }, { expireAfterSeconds: 0 });

// add plugin that converts mongoose to json
tokenSchema.plugin(toJSON);

/**
 * @typedef Token
 */
const Token = mongoose.model('Token', tokenSchema);

module.exports = Token;
