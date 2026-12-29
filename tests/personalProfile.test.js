const test = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, registerTestUser } = require('./helpers/testServer');

async function createPin(ctx, account, title) {
  const response = await ctx.requestJson('/api/pins', {
    method: 'POST',
    headers: account.headers,
    body: {
      title,
      description: 'Семейная фотография из поездки.',
      imageUrl: 'https://example.com/photo.jpg',
      author: 'Подставное имя'
    }
  });
  assert.equal(response.status, 201, response.data.reason);
  assert.equal(response.data.status, 'approved');
  assert.equal(response.data.pin.author, account.user.displayName);
  return response.data.pin.id;
}

test('Гостю закрыты профиль и его разделы', async (t) => {
  const ctx = await startTestServer();
  t.after(ctx.close);
  for (const route of ['', '/pins', '/likes', '/boards']) {
    const response = await ctx.requestJson('/api/users/me' + route);
    assert.equal(response.status, 401);
  }
  const patch = await ctx.requestJson('/api/users/me', {
    method: 'PATCH', body: { displayName: 'Имя гостя' }
  });
  assert.equal(patch.status, 401);
});

test('Профиль возвращает только данные своего аккаунта и проверяет новое имя', async (t) => {
  const ctx = await startTestServer();
  t.after(ctx.close);
  const { headers, user } = await registerTestUser(ctx, 'own_profile', 'Анна Орлова');
  const profile = await ctx.requestJson('/api/users/me', { headers });
  assert.equal(profile.status, 200);
  assert.deepEqual(profile.data.user, user);
  assert.equal(profile.data.user.avatarUrl, null);

  const patch = (displayName) => ctx.requestJson('/api/users/me', {
    method: 'PATCH', headers, body: { displayName, role: 'moderator', id: 1 }
  });
  const updated = await patch('  Анна Петрова  ');
  assert.equal(updated.status, 200);
  assert.equal(updated.data.user.displayName, 'Анна Петрова');
  assert.equal(updated.data.user.role, 'user');
  assert.equal(updated.data.user.id, user.id);
  const rejected = await patch('казино');
  assert.equal(rejected.status, 400);

  const refreshed = await ctx.requestJson('/api/auth/me', { headers });
  assert.equal(refreshed.data.user.displayName, 'Анна Петрова');
});

test('Мои пины, лайки и коллекции разделены по аккаунтам', async (t) => {
  const ctx = await startTestServer();
  t.after(ctx.close);
  const alice = await registerTestUser(ctx, 'alice_rubin', 'Анна Орлова');
  const bob = await registerTestUser(ctx, 'bob_rubin', 'Борис Орлов');
  const alicePin = await createPin(ctx, alice, 'Летний вечер на даче');
  const bobPin = await createPin(ctx, bob, 'Утро на берегу Волги');

  const boardFor = (account, title) => ctx.requestJson('/api/boards', {
    method: 'POST', headers: account.headers, body: { title }
  });
  const aliceBoard = await boardFor(alice, 'Летние фотографии');
  const bobBoard = await boardFor(bob, 'Семейный альбом');
  assert.equal(aliceBoard.status, 201);
  assert.equal(bobBoard.status, 201);

  const toggle = (account, pin) => ctx.requestJson('/api/pins/' + pin + '/like', {
    method: 'POST', headers: account.headers
  });
  assert.equal((await toggle(alice, bobPin)).status, 200);
  assert.equal((await toggle(bob, alicePin)).status, 200);

  const list = async (account, suffix, key) => {
    const response = await ctx.requestJson('/api/users/me/' + suffix, { headers: account.headers });
    assert.equal(response.status, 200);
    return response.data[key].map((entry) => entry.id);
  };
  assert.deepEqual(await list(alice, 'pins', 'pins'), [alicePin]);
  assert.deepEqual(await list(bob, 'pins', 'pins'), [bobPin]);
  assert.deepEqual(await list(alice, 'likes', 'pins'), [bobPin]);
  assert.deepEqual(await list(bob, 'likes', 'pins'), [alicePin]);
  assert.deepEqual(await list(alice, 'boards', 'boards'), [aliceBoard.data.board.id]);
  assert.deepEqual(await list(bob, 'boards', 'boards'), [bobBoard.data.board.id]);
  assert.equal((await toggle(alice, bobPin)).data.likedByMe, false);
  assert.deepEqual(await list(alice, 'likes', 'pins'), []);
  assert.deepEqual(await list(bob, 'likes', 'pins'), [alicePin]);
});
