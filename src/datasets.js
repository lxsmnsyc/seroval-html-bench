// The data that each benchmark embeds in a page. Every dataset is made from a seeded
// random generator, so each run embeds the same values.

/** Returns a random generator of numbers in [0, 1) from a seed (mulberry32). */
function createRandom(seed) {
  let state = seed;
  return function random() {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = [
  'pretty', 'large', 'big', 'small', 'tall', 'short', 'long', 'handsome', 'plain', 'quaint',
  'clean', 'elegant', 'easy', 'angry', 'crazy', 'helpful', 'mushy', 'odd', 'unsightly',
  'adorable', 'important', 'inexpensive', 'cheap', 'expensive', 'fancy', 'red', 'yellow',
  'blue', 'green', 'pink', 'brown', 'purple', 'white', 'black', 'orange', 'table', 'chair',
  'house', 'bbq', 'desk', 'car', 'pony', 'cookie', 'sandwich', 'burger', 'pizza', 'mouse',
];

/** Picks a word. */
function pickWord(random) {
  return WORDS[Math.floor(random() * WORDS.length)];
}

/** Makes a sentence of `count` words. */
function makeSentence(random, count) {
  let text = pickWord(random);
  for (let i = 1; i < count; i++) {
    text += ` ${pickWord(random)}`;
  }
  return text;
}

/** Rows of plain objects, as a table or a list page holds. Plain JSON can hold it. */
function makeRows(count) {
  const random = createRandom(1);
  const rows = [];
  for (let i = 0; i < count; i++) {
    rows.push({
      id: i + 1,
      label: makeSentence(random, 3),
      done: random() < 0.3,
      score: Math.round(random() * 100000) / 100,
    });
  }
  return { rows };
}

/** A tree of nested objects and arrays. Plain JSON can hold it. */
function makeTree(depth, width) {
  const random = createRandom(2);
  function makeNode(level) {
    const node = { name: makeSentence(random, 2), value: Math.floor(random() * 1000), children: [] };
    if (level < depth) {
      for (let i = 0; i < width; i++) {
        node.children.push(makeNode(level + 1));
      }
    }
    return node;
  }
  return makeNode(0);
}

/**
 * Users and posts with the values that plain JSON cannot hold: dates, maps, sets,
 * shared references (each post points at its author object) and a cycle.
 */
function makeGraph(userCount, postCount) {
  const random = createRandom(3);
  const users = [];
  for (let i = 0; i < userCount; i++) {
    const tags = new Set();
    for (let t = 0; t < 3; t++) {
      tags.add(pickWord(random));
    }
    users.push({
      id: i + 1,
      name: makeSentence(random, 2),
      joined: new Date(Date.UTC(2020, 0, 1) + Math.floor(random() * 1e11)),
      tags,
      friends: [],
    });
  }
  for (const user of users) {
    // Friends are references to other user objects, so users form cycles.
    for (let f = 0; f < 2; f++) {
      user.friends.push(users[Math.floor(random() * users.length)]);
    }
  }
  const posts = new Map();
  for (let i = 0; i < postCount; i++) {
    posts.set(`post-${i + 1}`, {
      author: users[Math.floor(random() * users.length)],
      title: makeSentence(random, 5),
      created: new Date(Date.UTC(2024, 0, 1) + Math.floor(random() * 1e10)),
      likes: Math.floor(random() * 500),
    });
  }
  return { users, posts };
}

/**
 * Long strings with the characters that an embed must escape: `<`, `</script>`, quotes,
 * backslashes, line separators and text outside ASCII. Plain JSON can hold it.
 */
function makeText(count) {
  const random = createRandom(4);
  const items = [];
  for (let i = 0; i < count; i++) {
    items.push({
      html: `<p class="x">${makeSentence(random, 20)}</p></script><!-- ${i} -->`,
      quote: `"${makeSentence(random, 8)}" \\ 'single'   line   para`,
      unicode: `héllo wörld ✓ 漢字 🎉 ${makeSentence(random, 6)}`,
    });
  }
  return { items };
}

/**
 * The datasets. `plain` marks the ones that `JSON.stringify` keeps whole, so the native
 * JSON baseline runs on them only.
 */
export const DATASETS = [
  { name: 'rows-100', plain: true, make: () => makeRows(100) },
  { name: 'rows-1000', plain: true, make: () => makeRows(1000) },
  { name: 'rows-10000', plain: true, make: () => makeRows(10000) },
  { name: 'tree-4x6', plain: true, make: () => makeTree(6, 4) },
  { name: 'graph-200', plain: false, make: () => makeGraph(200, 1000) },
  { name: 'text-500', plain: true, make: () => makeText(500) },
];
