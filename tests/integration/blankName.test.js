import request from 'supertest';
import httpStatus from 'http-status';
import app from '../../src/app.js';
import setupTestDB from '../utils/setupTestDB.js';
import { User } from '../../src/models/index.js';
import { userOne, admin, insertUsers } from '../fixtures/user.fixture.js';
import { userOneAccessToken, adminAccessToken } from '../fixtures/token.fixture.js';

setupTestDB();

describe('Name made of spaces only', () => {
  const newUser = { email: 'new.user@example.com', password: ' password1 ' };
  const requests = {
    register: (name) =>
      request(app)
        .post('/v1/auth/register')
        .send({ ...newUser, name }),
    'create user': (name) =>
      request(app)
        .post('/v1/users')
        .set('Authorization', `Bearer ${adminAccessToken}`)
        .send({ ...newUser, name, role: 'user' }),
    'self update': (name) =>
      request(app).patch(`/v1/users/${userOne._id}`).set('Authorization', `Bearer ${userOneAccessToken}`).send({ name }),
  };

  beforeEach(() => insertUsers([userOne, admin]));

  test.each(Object.keys(requests))('should be rejected by the request validation on %s', async (route) => {
    const res = await requests[route]('   ').expect(httpStatus.BAD_REQUEST);

    // not the message of the mongoose validation, which is masked as a 500 in production
    expect(res.body.message).toBe('"name" is not allowed to be empty');
    expect(await User.countDocuments()).toBe(2);
    expect((await User.findById(userOne._id)).name).toBe(userOne.name);
  });

  test.each(Object.keys(requests))('should still accept and trim a padded name on %s', async (route) => {
    const res = await requests[route]('  New Name  ');

    expect((res.body.user || res.body).name).toBe('New Name');
  });
});
