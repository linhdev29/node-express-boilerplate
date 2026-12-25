import { jest } from '@jest/globals';
import request from 'supertest';
import faker from 'faker';
import httpStatus from 'http-status';
import app from '../../src/app.js';
import setupTestDB from '../utils/setupTestDB.js';
import { User, Token } from '../../src/models/index.js';
import { tokenService, userService } from '../../src/services/index.js';
import tokenTypes from '../../src/config/tokens.js';
import { userOne, userTwo, admin, insertUsers } from '../fixtures/user.fixture.js';
import { userOneAccessToken, adminAccessToken } from '../fixtures/token.fixture.js';

setupTestDB();

describe('User routes', () => {
  describe('POST /v1/users', () => {
    let newUser;

    beforeEach(() => {
      newUser = {
        name: faker.name.findName(),
        email: faker.internet.email().toLowerCase(),
        password: 'password1',
        role: 'user',
      };
    });

    test('should return 201 and successfully create new user if data is ok', async () => {
      await insertUsers([admin]);

      const res = await request(app)
        .post('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send(newUser)
        .expect(httpStatus.CREATED);

      expect(res.body).not.toHaveProperty('password');
      expect(res.body).toEqual({
        id: expect.anything(),
        name: newUser.name,
        email: newUser.email,
        role: newUser.role,
        isEmailVerified: false,
      });

      const dbUser = await User.findById(res.body.id);
      expect(dbUser).toBeDefined();
      expect(dbUser.password).not.toBe(newUser.password);
      expect(dbUser).toMatchObject({ name: newUser.name, email: newUser.email, role: newUser.role, isEmailVerified: false });
    });

    test('should be able to create an admin as well', async () => {
      await insertUsers([admin]);
      newUser.role = 'admin';

      const res = await request(app)
        .post('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send(newUser)
        .expect(httpStatus.CREATED);

      expect(res.body.role).toBe('admin');

      const dbUser = await User.findById(res.body.id);
      expect(dbUser.role).toBe('admin');
    });

    test('should return 401 error if access token is missing', async () => {
      await request(app).post('/v1/users').send(newUser).expect(httpStatus.UNAUTHORIZED);
    });

    test('should return 403 error if logged in user is not admin', async () => {
      await insertUsers([userOne]);

      await request(app)
        .post('/v1/users')
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .send(newUser)
        .expect(httpStatus.FORBIDDEN);
    });

    test('should return 400 error if email is invalid', async () => {
      await insertUsers([admin]);
      newUser.email = 'invalidEmail';

      await request(app)
        .post('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send(newUser)
        .expect(httpStatus.BAD_REQUEST);
    });

    test('should return 400 error if email is already used', async () => {
      await insertUsers([admin, userOne]);
      newUser.email = userOne.email;

      await request(app)
        .post('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send(newUser)
        .expect(httpStatus.BAD_REQUEST);
    });

    test('should return 400 error if password length is less than 8 characters', async () => {
      await insertUsers([admin]);
      newUser.password = 'passwo1';

      await request(app)
        .post('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send(newUser)
        .expect(httpStatus.BAD_REQUEST);
    });

    test('should return 400 error if password does not contain both letters and numbers', async () => {
      await insertUsers([admin]);
      newUser.password = 'password';

      await request(app)
        .post('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send(newUser)
        .expect(httpStatus.BAD_REQUEST);

      newUser.password = '1111111';

      await request(app)
        .post('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send(newUser)
        .expect(httpStatus.BAD_REQUEST);
    });

    test('should return 400 error if role is neither user nor admin', async () => {
      await insertUsers([admin]);
      newUser.role = 'invalid';

      await request(app)
        .post('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send(newUser)
        .expect(httpStatus.BAD_REQUEST);
    });
  });

  describe('duplicate keys that the email check did not catch', () => {
    const emailTaken = { statusCode: httpStatus.BAD_REQUEST, message: 'Email already taken' };

    beforeEach(async () => {
      await User.init(); // the unique index must exist
      // as if the other request had not saved yet when the check ran
      jest.spyOn(User, 'isEmailTaken').mockResolvedValue(false);
    });

    test('should create one user and return 400 for the other if they are created concurrently', async () => {
      const register = () =>
        request(app)
          .post('/v1/auth/register')
          .send({ name: 'New User', email: 'new.user@example.com', password: 'password1' });

      const responses = await Promise.all([register(), register()]);

      expect(responses.map((res) => res.status).sort()).toEqual([httpStatus.CREATED, httpStatus.BAD_REQUEST]);
      const { body } = responses.find((res) => res.status === httpStatus.BAD_REQUEST);
      expect(body).toEqual({ code: httpStatus.BAD_REQUEST, message: 'Email already taken' });
      expect(await User.countDocuments()).toBe(1);
    });

    test('should reject an email change with 400 and keep the user and their tokens', async () => {
      await insertUsers([userOne, userTwo]);
      await tokenService.generateVerifyEmailToken({ id: userOne._id });

      await expect(userService.updateUserById(userOne._id, { email: userTwo.email })).rejects.toMatchObject(emailTaken);

      expect((await User.findById(userOne._id)).email).toBe(userOne.email);
      expect(await Token.countDocuments()).toBe(1);
    });

    test('should not report another duplicate key as a taken email', async () => {
      await insertUsers([userOne]);
      const body = { _id: userOne._id, name: 'New User', email: 'new.user@example.com', password: 'password1' };
      await expect(userService.createUser(body)).rejects.toMatchObject({ code: 11000, keyPattern: { _id: 1 } });

      const error = Object.assign(new Error('E11000'), { code: 11000, keyPattern: { phone: 1 } });
      jest.spyOn(User.prototype, 'save').mockRejectedValueOnce(error);
      await expect(userService.updateUserById(userOne._id, { name: 'New Name' })).rejects.toBe(error);
    });
  });

  describe('GET /v1/users', () => {
    test('should return 200 and apply the default query options', async () => {
      await insertUsers([userOne, userTwo, admin]);

      const res = await request(app)
        .get('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send()
        .expect(httpStatus.OK);

      expect(res.body).toEqual({
        results: expect.any(Array),
        page: 1,
        limit: 10,
        totalPages: 1,
        totalResults: 3,
      });
      expect(res.body.results).toHaveLength(3);
      expect(res.body.results[0]).toEqual({
        id: userOne._id.toHexString(),
        name: userOne.name,
        email: userOne.email,
        role: userOne.role,
        isEmailVerified: userOne.isEmailVerified,
      });
    });

    test('should return 401 if access token is missing', async () => {
      await insertUsers([userOne, userTwo, admin]);

      await request(app).get('/v1/users').send().expect(httpStatus.UNAUTHORIZED);
    });

    test('should return 403 if a non-admin is trying to access all users', async () => {
      await insertUsers([userOne, userTwo, admin]);

      await request(app)
        .get('/v1/users')
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .send()
        .expect(httpStatus.FORBIDDEN);
    });

    test('should correctly apply filter on name field', async () => {
      await insertUsers([userOne, userTwo, admin]);

      const res = await request(app)
        .get('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .query({ name: userOne.name })
        .send()
        .expect(httpStatus.OK);

      expect(res.body).toEqual({
        results: expect.any(Array),
        page: 1,
        limit: 10,
        totalPages: 1,
        totalResults: 1,
      });
      expect(res.body.results).toHaveLength(1);
      expect(res.body.results[0].id).toBe(userOne._id.toHexString());
    });

    test('should correctly apply filter on role field', async () => {
      await insertUsers([userOne, userTwo, admin]);

      const res = await request(app)
        .get('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .query({ role: 'user' })
        .send()
        .expect(httpStatus.OK);

      expect(res.body).toEqual({
        results: expect.any(Array),
        page: 1,
        limit: 10,
        totalPages: 1,
        totalResults: 2,
      });
      expect(res.body.results).toHaveLength(2);
      expect(res.body.results[0].id).toBe(userOne._id.toHexString());
      expect(res.body.results[1].id).toBe(userTwo._id.toHexString());
    });

    test('should correctly sort the returned array if descending sort param is specified', async () => {
      await insertUsers([userOne, userTwo, admin]);

      const res = await request(app)
        .get('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .query({ sortBy: 'role:desc' })
        .send()
        .expect(httpStatus.OK);

      expect(res.body).toEqual({
        results: expect.any(Array),
        page: 1,
        limit: 10,
        totalPages: 1,
        totalResults: 3,
      });
      expect(res.body.results).toHaveLength(3);
      expect(res.body.results[0].id).toBe(userOne._id.toHexString());
      expect(res.body.results[1].id).toBe(userTwo._id.toHexString());
      expect(res.body.results[2].id).toBe(admin._id.toHexString());
    });

    test('should correctly sort the returned array if ascending sort param is specified', async () => {
      await insertUsers([userOne, userTwo, admin]);

      const res = await request(app)
        .get('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .query({ sortBy: 'role:asc' })
        .send()
        .expect(httpStatus.OK);

      expect(res.body).toEqual({
        results: expect.any(Array),
        page: 1,
        limit: 10,
        totalPages: 1,
        totalResults: 3,
      });
      expect(res.body.results).toHaveLength(3);
      expect(res.body.results[0].id).toBe(admin._id.toHexString());
      expect(res.body.results[1].id).toBe(userOne._id.toHexString());
      expect(res.body.results[2].id).toBe(userTwo._id.toHexString());
    });

    test('should correctly sort the returned array if multiple sorting criteria are specified', async () => {
      await insertUsers([userOne, userTwo, admin]);

      const res = await request(app)
        .get('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .query({ sortBy: 'role:desc,name:asc' })
        .send()
        .expect(httpStatus.OK);

      expect(res.body).toEqual({
        results: expect.any(Array),
        page: 1,
        limit: 10,
        totalPages: 1,
        totalResults: 3,
      });
      expect(res.body.results).toHaveLength(3);

      const expectedOrder = [userOne, userTwo, admin].sort((a, b) => {
        if (a.role < b.role) {
          return 1;
        }
        if (a.role > b.role) {
          return -1;
        }
        return a.name < b.name ? -1 : 1;
      });

      expectedOrder.forEach((user, index) => {
        expect(res.body.results[index].id).toBe(user._id.toHexString());
      });
    });

    test('should limit returned array if limit param is specified', async () => {
      await insertUsers([userOne, userTwo, admin]);

      const res = await request(app)
        .get('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .query({ limit: 2 })
        .send()
        .expect(httpStatus.OK);

      expect(res.body).toEqual({
        results: expect.any(Array),
        page: 1,
        limit: 2,
        totalPages: 2,
        totalResults: 3,
      });
      expect(res.body.results).toHaveLength(2);
      expect(res.body.results[0].id).toBe(userOne._id.toHexString());
      expect(res.body.results[1].id).toBe(userTwo._id.toHexString());
    });

    test('should accept a limit of 100 and return 400 above it', async () => {
      await insertUsers([admin]);
      const getUsers = (limit) =>
        request(app).get('/v1/users').set('Authorization', `Bearer ${adminAccessToken}`).query({ limit });

      const res = await getUsers(100).expect(httpStatus.OK);
      expect(res.body.limit).toBe(100);
      await getUsers(101).expect(httpStatus.BAD_REQUEST);
    });

    test('should return the correct page if page and limit params are specified', async () => {
      await insertUsers([userOne, userTwo, admin]);

      const res = await request(app)
        .get('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .query({ page: 2, limit: 2 })
        .send()
        .expect(httpStatus.OK);

      expect(res.body).toEqual({
        results: expect.any(Array),
        page: 2,
        limit: 2,
        totalPages: 2,
        totalResults: 3,
      });
      expect(res.body.results).toHaveLength(1);
      expect(res.body.results[0].id).toBe(admin._id.toHexString());
    });
  });

  describe('GET /v1/users/:userId', () => {
    test('should return 200 and the user object if data is ok', async () => {
      await insertUsers([userOne]);

      const res = await request(app)
        .get(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .send()
        .expect(httpStatus.OK);

      expect(res.body).not.toHaveProperty('password');
      expect(res.body).toEqual({
        id: userOne._id.toHexString(),
        email: userOne.email,
        name: userOne.name,
        role: userOne.role,
        isEmailVerified: userOne.isEmailVerified,
      });
    });

    test('should return 401 error if access token is missing', async () => {
      await insertUsers([userOne]);

      await request(app).get(`/v1/users/${userOne._id}`).send().expect(httpStatus.UNAUTHORIZED);
    });

    test('should return 403 error if user is trying to get another user', async () => {
      await insertUsers([userOne, userTwo]);

      await request(app)
        .get(`/v1/users/${userTwo._id}`)
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .send()
        .expect(httpStatus.FORBIDDEN);
    });

    test('should return 200 and the user object if admin is trying to get another user', async () => {
      await insertUsers([userOne, admin]);

      await request(app)
        .get(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send()
        .expect(httpStatus.OK);
    });

    test('should return 400 error if userId is not a valid mongo id', async () => {
      await insertUsers([admin]);

      await request(app)
        .get('/v1/users/invalidId')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send()
        .expect(httpStatus.BAD_REQUEST);
    });

    test('should return 404 error if user is not found', async () => {
      await insertUsers([admin]);

      await request(app)
        .get(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send()
        .expect(httpStatus.NOT_FOUND);
    });
  });

  describe('DELETE /v1/users/:userId', () => {
    test('should return 204 if data is ok', async () => {
      await insertUsers([userOne]);

      await request(app)
        .delete(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .send()
        .expect(httpStatus.NO_CONTENT);

      const dbUser = await User.findById(userOne._id);
      expect(dbUser).toBeNull();
    });

    test('should delete all tokens of the user and nobody else', async () => {
      await insertUsers([userOne, userTwo]);
      await tokenService.generateAuthTokens({ id: userOne._id });
      await tokenService.generateResetPasswordToken(userOne.email);
      await tokenService.generateVerifyEmailToken({ id: userOne._id });
      await tokenService.generateAuthTokens({ id: userTwo._id });

      await request(app)
        .delete(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .expect(httpStatus.NO_CONTENT);

      expect((await Token.find()).map((token) => token.user)).toEqual([userTwo._id]);
    });

    test('should return 401 error if access token is missing', async () => {
      await insertUsers([userOne]);

      await request(app).delete(`/v1/users/${userOne._id}`).send().expect(httpStatus.UNAUTHORIZED);
    });

    test('should return 403 error if user is trying to delete another user', async () => {
      await insertUsers([userOne, userTwo]);

      await request(app)
        .delete(`/v1/users/${userTwo._id}`)
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .send()
        .expect(httpStatus.FORBIDDEN);
    });

    test('should return 204 if admin is trying to delete another user', async () => {
      await insertUsers([userOne, admin]);

      await request(app)
        .delete(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send()
        .expect(httpStatus.NO_CONTENT);
    });

    test('should return 400 error if userId is not a valid mongo id', async () => {
      await insertUsers([admin]);

      await request(app)
        .delete('/v1/users/invalidId')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send()
        .expect(httpStatus.BAD_REQUEST);
    });

    test('should return 404 error if user already is not found', async () => {
      await insertUsers([admin]);

      await request(app)
        .delete(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send()
        .expect(httpStatus.NOT_FOUND);
    });
  });

  describe('PATCH /v1/users/:userId', () => {
    test('should return 200 and successfully update user if data is ok', async () => {
      await insertUsers([userOne]);
      const updateBody = {
        name: faker.name.findName(),
        email: faker.internet.email().toLowerCase(),
        password: 'newPassword1',
      };

      const res = await request(app)
        .patch(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .send({ ...updateBody, currentPassword: userOne.password })
        .expect(httpStatus.OK);

      expect(res.body).not.toHaveProperty('password');
      expect(res.body).toEqual({
        id: userOne._id.toHexString(),
        name: updateBody.name,
        email: updateBody.email,
        role: 'user',
        isEmailVerified: false,
      });

      const dbUser = await User.findById(userOne._id);
      expect(await dbUser.isPasswordMatch(updateBody.password)).toBe(true);
      expect(dbUser).toMatchObject({ name: updateBody.name, email: updateBody.email, role: 'user' });
    });

    test('should return 401 error if access token is missing', async () => {
      await insertUsers([userOne]);
      const updateBody = { name: faker.name.findName() };

      await request(app).patch(`/v1/users/${userOne._id}`).send(updateBody).expect(httpStatus.UNAUTHORIZED);
    });

    test('should return 403 if user is updating another user', async () => {
      await insertUsers([userOne, userTwo]);
      const updateBody = { name: faker.name.findName() };

      await request(app)
        .patch(`/v1/users/${userTwo._id}`)
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .send(updateBody)
        .expect(httpStatus.FORBIDDEN);
    });

    test('should return 200 and successfully update user if admin is updating another user', async () => {
      await insertUsers([userOne, admin]);
      const updateBody = { name: faker.name.findName() };

      await request(app)
        .patch(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send(updateBody)
        .expect(httpStatus.OK);
    });

    test('should return 404 if admin is updating another user that is not found', async () => {
      await insertUsers([admin]);
      const updateBody = { name: faker.name.findName() };

      await request(app)
        .patch(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send(updateBody)
        .expect(httpStatus.NOT_FOUND);
    });

    test('should return 400 error if userId is not a valid mongo id', async () => {
      await insertUsers([admin]);
      const updateBody = { name: faker.name.findName() };

      await request(app)
        .patch(`/v1/users/invalidId`)
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send(updateBody)
        .expect(httpStatus.BAD_REQUEST);
    });

    test('should return 400 if email is invalid', async () => {
      await insertUsers([userOne]);
      const updateBody = { email: 'invalidEmail' };

      await request(app)
        .patch(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .send(updateBody)
        .expect(httpStatus.BAD_REQUEST);
    });

    test('should return 400 if email is already taken', async () => {
      await insertUsers([userOne, userTwo]);
      const updateBody = { email: userTwo.email, currentPassword: userOne.password };

      const res = await request(app)
        .patch(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .send(updateBody)
        .expect(httpStatus.BAD_REQUEST);

      expect(res.body.message).toBe('Email already taken');
    });

    test('should not return 400 if email is my email', async () => {
      await insertUsers([userOne]);
      const updateBody = { email: userOne.email };

      await request(app)
        .patch(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .send(updateBody)
        .expect(httpStatus.OK);
    });

    test('should return 400 if password length is less than 8 characters', async () => {
      await insertUsers([userOne]);
      const updateBody = { password: 'passwo1' };

      await request(app)
        .patch(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .send(updateBody)
        .expect(httpStatus.BAD_REQUEST);
    });

    test('should return 400 if password does not contain both letters and numbers', async () => {
      await insertUsers([userOne]);
      const updateBody = { password: 'password' };

      await request(app)
        .patch(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .send(updateBody)
        .expect(httpStatus.BAD_REQUEST);

      updateBody.password = '11111111';

      await request(app)
        .patch(`/v1/users/${userOne._id}`)
        .set('Authorization', `Bearer ${userOneAccessToken}`)
        .send(updateBody)
        .expect(httpStatus.BAD_REQUEST);
    });

    describe('changing password', () => {
      const patchUser = (userId, accessToken, body) =>
        request(app).patch(`/v1/users/${userId}`).set('Authorization', `Bearer ${accessToken}`).send(body);

      test.each([
        ['missing', {}],
        ['wrong', { currentPassword: 'wrongPassword1' }],
      ])('should return 400 and change nothing if currentPassword is %s', async (_, extra) => {
        await insertUsers([userOne]);
        await tokenService.generateAuthTokens({ id: userOne._id });

        await patchUser(userOne._id, userOneAccessToken, { name: 'New Name', password: 'newPassword1', ...extra }).expect(
          httpStatus.BAD_REQUEST
        );

        const dbUser = await User.findById(userOne._id);
        expect(dbUser.name).toBe(userOne.name);
        expect(await dbUser.isPasswordMatch(userOne.password)).toBe(true);
        expect(await Token.countDocuments({ user: userOne._id })).toBe(1);
      });

      test('should require currentPassword from an admin updating themselves, however the id is written', async () => {
        await insertUsers([admin]);
        const body = { password: 'newPassword1' };

        await patchUser(admin._id, adminAccessToken, body).expect(httpStatus.BAD_REQUEST);
        await patchUser(admin._id.toHexString().toUpperCase(), adminAccessToken, body).expect(httpStatus.BAD_REQUEST);
        await patchUser(admin._id, adminAccessToken, { ...body, currentPassword: admin.password }).expect(httpStatus.OK);
      });

      test('should return 400 if currentPassword is the only field', async () => {
        await insertUsers([userOne]);

        await patchUser(userOne._id, userOneAccessToken, { currentPassword: userOne.password }).expect(
          httpStatus.BAD_REQUEST
        );
      });

      test('should revoke only the refresh and reset password tokens of the user', async () => {
        await insertUsers([userOne, userTwo]);
        const { refresh } = await tokenService.generateAuthTokens({ id: userOne._id });
        await tokenService.generateResetPasswordToken(userOne.email);
        await tokenService.generateVerifyEmailToken({ id: userOne._id });
        await tokenService.generateAuthTokens({ id: userTwo._id });

        const res = await patchUser(userOne._id, userOneAccessToken, {
          password: 'newPassword1',
          currentPassword: userOne.password,
        }).expect(httpStatus.OK);

        expect(res.body).not.toHaveProperty('currentPassword');
        await request(app)
          .post('/v1/auth/refresh-tokens')
          .send({ refreshToken: refresh.token })
          .expect(httpStatus.UNAUTHORIZED);
        const dbTokens = await Token.find({ user: userOne._id });
        expect(dbTokens.map((token) => token.type)).toEqual([tokenTypes.VERIFY_EMAIL]);
        expect(await Token.countDocuments({ user: userTwo._id })).toBe(1);
      });

      test('should return 409 and keep the new password if it changes after currentPassword was checked', async () => {
        await insertUsers([userOne]);
        const { updateUserById } = userService;
        jest.spyOn(userService, 'updateUserById').mockImplementationOnce(async (...args) => {
          await updateUserById(userOne._id, { password: 'resetPassword1' });
          return updateUserById(...args);
        });

        await patchUser(userOne._id, userOneAccessToken, {
          password: 'otherPassword1',
          currentPassword: userOne.password,
        }).expect(httpStatus.CONFLICT);

        const dbUser = await User.findById(userOne._id);
        expect(await dbUser.isPasswordMatch('resetPassword1')).toBe(true);
      });

      test('should let an admin change the password of another user without currentPassword and revoke tokens', async () => {
        await insertUsers([userOne, admin]);
        await tokenService.generateAuthTokens({ id: userOne._id });

        await patchUser(userOne._id, adminAccessToken, { password: 'newPassword1' }).expect(httpStatus.OK);

        const dbUser = await User.findById(userOne._id);
        expect(await dbUser.isPasswordMatch('newPassword1')).toBe(true);
        expect(await Token.countDocuments({ user: userOne._id })).toBe(0);
      });
    });

    describe('tokenVersion', () => {
      const changePassword = (password) => userService.updateUserById(userOne._id, { password });
      const runBeforeNextSave = (action) => {
        const originalSave = User.prototype.save;
        jest.spyOn(User.prototype, 'save').mockImplementationOnce(async function (...args) {
          await action();
          return originalSave.apply(this, args);
        });
      };

      beforeEach(async () => {
        await insertUsers([userOne]);
        // like the users created before the field existed
        await User.collection.updateOne({ _id: userOne._id }, { $unset: { tokenVersion: '' } });
      });

      test('should be incremented only when the password changes', async () => {
        await userService.updateUserById(userOne._id, { name: 'New Name' });
        expect((await User.findById(userOne._id)).tokenVersion).toBe(0);

        await changePassword('newPassword1');
        expect((await User.findById(userOne._id)).tokenVersion).toBe(1);
      });

      test('should be incremented by each of two overlapping password changes', async () => {
        runBeforeNextSave(() => changePassword('newPassword1'));

        await changePassword('newPassword2');

        const dbUser = await User.findById(userOne._id);
        expect(dbUser.tokenVersion).toBe(2);
        expect(await dbUser.isPasswordMatch('newPassword2')).toBe(true);
      });

      test('should not be reset by another update overlapping a password change', async () => {
        runBeforeNextSave(() => changePassword('newPassword1'));

        await userService.updateUserById(userOne._id, { name: 'New Name' });

        expect(await User.findById(userOne._id)).toMatchObject({ name: 'New Name', tokenVersion: 1 });
      });

      test('should be rejected in the request body and never be returned', async () => {
        const patch = (body) =>
          request(app).patch(`/v1/users/${userOne._id}`).set('Authorization', `Bearer ${userOneAccessToken}`).send(body);

        await patch({ tokenVersion: 5 }).expect(httpStatus.BAD_REQUEST);
        const res = await patch({ name: 'New Name' }).expect(httpStatus.OK);

        expect(res.body).not.toHaveProperty('tokenVersion');
      });
    });

    describe('changing email', () => {
      const patchEmail = (email, extra) =>
        request(app)
          .patch(`/v1/users/${userOne._id}`)
          .set('Authorization', `Bearer ${userOneAccessToken}`)
          .send({ email, ...extra });

      beforeEach(async () => {
        await insertUsers([{ ...userOne, isEmailVerified: true }]);
        await tokenService.generateAuthTokens({ id: userOne._id });
        await tokenService.generateResetPasswordToken(userOne.email);
        await tokenService.generateVerifyEmailToken({ id: userOne._id });
      });

      test.each([
        ['missing', {}],
        ['wrong', { currentPassword: 'wrongPassword1' }],
      ])('should return 400 and change nothing if currentPassword is %s', async (_, extra) => {
        await patchEmail('new.address@example.com', extra).expect(httpStatus.BAD_REQUEST);

        const dbUser = await User.findById(userOne._id);
        expect(dbUser).toMatchObject({ email: userOne.email, isEmailVerified: true });
        expect(await Token.countDocuments({ user: userOne._id })).toBe(3);
      });

      test('should return 409 if the password changes after currentPassword was checked', async () => {
        const { updateUserById } = userService;
        jest.spyOn(userService, 'updateUserById').mockImplementationOnce(async (...args) => {
          await updateUserById(userOne._id, { password: 'resetPassword1' });
          return updateUserById(...args);
        });

        await patchEmail('new.address@example.com', { currentPassword: userOne.password }).expect(httpStatus.CONFLICT);

        expect((await User.findById(userOne._id)).email).toBe(userOne.email);
      });

      test('should not undo an email change that happens while the old email is sent again', async () => {
        const { updateUserById } = userService;
        jest.spyOn(userService, 'updateUserById').mockImplementationOnce(async (...args) => {
          await updateUserById(userOne._id, { email: 'new.address@example.com' });
          return updateUserById(...args);
        });

        await patchEmail(userOne.email, { name: 'New Name' }).expect(httpStatus.OK);

        const dbUser = await User.findById(userOne._id);
        expect(dbUser).toMatchObject({ email: 'new.address@example.com', name: 'New Name' });
      });

      test('should not require currentPassword from an admin changing the email of another user', async () => {
        await insertUsers([admin]);

        await request(app)
          .patch(`/v1/users/${userOne._id}`)
          .set('Authorization', `Bearer ${adminAccessToken}`)
          .send({ email: 'new.address@example.com' })
          .expect(httpStatus.OK);
      });

      test('should reset isEmailVerified and delete the tokens mailed to the old address', async () => {
        const res = await patchEmail('new.address@example.com', { currentPassword: userOne.password }).expect(httpStatus.OK);

        expect(res.body.isEmailVerified).toBe(false);
        const dbUser = await User.findById(userOne._id);
        expect(dbUser).toMatchObject({ email: 'new.address@example.com', isEmailVerified: false });
        const dbTokens = await Token.find({ user: userOne._id });
        expect(dbTokens.map((token) => token.type)).toEqual([tokenTypes.REFRESH]);
      });

      test('should change nothing if the same email is sent in another case', async () => {
        const res = await patchEmail(userOne.email.toUpperCase()).expect(httpStatus.OK);

        expect(res.body).toMatchObject({ email: userOne.email, isEmailVerified: true });
        expect(await Token.countDocuments({ user: userOne._id })).toBe(3);
      });
    });
  });
});
