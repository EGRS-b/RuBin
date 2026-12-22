const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, 'data', 'likes.json');

function readLikes() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

function pinLikeStates(userId, likes = readLikes()) {
  const states = new Map();
  for (const { pinId, userId: ownerId } of likes) {
    const state = states.get(pinId) || { count: 0, likedByMe: false };
    state.count += 1;
    state.likedByMe ||= ownerId === userId;
    states.set(pinId, state);
  }
  return states;
}

function toggleLike(userId, pinId) {
  const likes = readLikes();
  const retained = likes.filter((item) => item.userId !== userId || item.pinId !== pinId);
  if (retained.length === likes.length) retained.push({ userId, pinId });

  const tempFile = FILE + '.' + process.pid + '.tmp';
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(tempFile, JSON.stringify(retained, null, 2), 'utf8');
    fs.renameSync(tempFile, FILE);
  } finally {
    fs.rmSync(tempFile, { force: true });
  }

  return pinLikeStates(userId, retained).get(pinId);
}

module.exports = { pinLikeStates, toggleLike };