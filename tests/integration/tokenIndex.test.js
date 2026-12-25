import setupTestDB from '../utils/setupTestDB.js';
import { Token } from '../../src/models/index.js';

setupTestDB();

describe('Token indexes', () => {
  test('should let MongoDB remove tokens as soon as they expire', async () => {
    await Token.init();
    // drop indexes left in the database by another version of the schema
    await Token.syncIndexes();

    const indexes = await Token.collection.indexes();

    expect(indexes).toContainEqual(expect.objectContaining({ key: { expires: 1 }, expireAfterSeconds: 0 }));
  });
});
