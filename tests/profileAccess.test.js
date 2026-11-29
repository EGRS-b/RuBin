const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startTestServer, registerTestUser } = require('./helpers/testServer');

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX2QAAAAASUVORK5CYII=',
  'base64'
);

function avatarForm(filename, bytes = png) {
  const form = new FormData();
  form.append('avatar', new Blob([bytes], { type: 'image/png' }), filename);
  return form;
}

test('Профиль принимает PNG и сохраняет прежнее фото при отказе модерации', async (t) => {
  const ctx = await startTestServer();
  t.after(ctx.close);
  const { headers } = await registerTestUser(ctx, 'photo_owner');
  const saved = await ctx.requestJson('/api/users/me', {
    method: 'PATCH', headers, body: avatarForm('portrait.png')
  });
  assert.equal(saved.status, 200, saved.data.reason);
  const url = saved.data.user.avatarUrl;
  assert.match(url, /^\/uploads\/avatars\/[a-f0-9-]{36}\.png$/);
  t.after(() => fs.rmSync(path.join(__dirname, '..', 'public', url.slice(1)), { force: true }));

  const image = await fetch(ctx.baseUrl + url);
  assert.equal(image.status, 200);
  assert.match(image.headers.get('content-type'), /^image\/png/);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);

  for (const form of [avatarForm('казино.png'), avatarForm('portrait.png', Buffer.from('text'))]) {
    const rejected = await ctx.requestJson('/api/users/me', { method: 'PATCH', headers, body: form });
    assert.equal(rejected.status, 400);
    const me = await ctx.requestJson('/api/users/me', { headers });
    assert.equal(me.data.user.avatarUrl, url);
  }
});

test.skip('Лайки требуют входа, переключаются по аккаунту и выдерживают одновременные запросы', async (t) => {
  const ctx = await startTestServer();
  t.after(ctx.close);
  const route = '/api/pins/1/like';
  const guest = await ctx.requestJson(route, { method: 'POST' });
  assert.equal(guest.status, 401);

  const first = await registerTestUser(ctx, 'first_liker');
  const second = await registerTestUser(ctx, 'second_liker');
  const feed = await ctx.requestJson('/api/pins');
  const initial = feed.data.pins.find((pin) => pin.id === 1).likes;
  const like = (account) => ctx.requestJson(route, { method: 'POST', headers: account.headers });

  const [one, two] = await Promise.all([like(first), like(second)]);
  for (const response of [one, two]) {
    assert.equal(response.status, 200);
    assert.equal(response.data.likedByMe, true);
  }
  assert.equal(Math.max(one.data.likes, two.data.likes), initial + 2);

  const removed = await like(first);
  assert.equal(removed.data.likes, initial + 1);
  assert.equal(removed.data.likedByMe, false);
  const repeat = await Promise.all([like(first), like(first)]);
  assert.ok(repeat.every((response) => response.status === 200));
  const ownFeed = await ctx.requestJson('/api/pins', { headers: first.headers });
  const pin = ownFeed.data.pins.find((entry) => entry.id === 1);
  assert.equal(pin.likes, initial + 1);
  assert.equal(pin.likedByMe, false);
  const secondFeed = await ctx.requestJson('/api/pins', { headers: second.headers });
  assert.equal(secondFeed.data.pins.find((entry) => entry.id === 1).likedByMe, true);
});

test.skip('Чужую персональную коллекцию нельзя увидеть или изменить', async (t) => {
  const ctx = await startTestServer();
  t.after(ctx.close);
  const owner = await registerTestUser(ctx, 'owner_board');
  const stranger = await registerTestUser(ctx, 'other_board');
  const created = await ctx.requestJson('/api/boards', {
    method: 'POST', headers: owner.headers, body: { title: 'Летние прогулки' }
  });
  assert.equal(created.status, 201, created.data.reason);
  const { id, ownerId } = created.data.board;
  assert.equal(ownerId, owner.user.id);

  for (const headers of [{}, stranger.headers]) {
    const all = await ctx.requestJson('/api/boards', { headers });
    assert.ok(all.data.boards.some((board) => board.ownerId == null));
    assert.ok(all.data.boards.every((board) => board.id !== id));
    assert.equal((await ctx.requestJson('/api/boards/' + id, { headers })).status, 404);
    const write = await ctx.requestJson('/api/boards/' + id + '/pins', {
      method: 'POST', headers, body: { pinId: 1 }
    });
    assert.equal(write.status, 404);
  }

  const own = await ctx.requestJson('/api/boards/' + id, { headers: owner.headers });
  assert.equal(own.status, 200);
  assert.deepEqual(own.data.board.pinIds, []);
});
