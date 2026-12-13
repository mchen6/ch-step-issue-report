'use strict';
// lib/plain.js: the common plain(), one file copied byte for byte into the pack's scenario and the Linear write
// tools, each copy pinned by its sha256 (test/plain.sha256). It keeps redact's own 12 tags and keeps a run of
// '*', '_' or '~' between two letters or digits, so as not to break a shape redact matches.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const FILE = path.join(__dirname, '..', 'lib', 'plain.js');
const {plain, OWN_TAGS, WITHHELD} = require(FILE);

test('the file is the pinned one: a change moves every copy together', () => {
  const sha = crypto.createHash('sha256').update(fs.readFileSync(FILE)).digest('hex');
  assert.strictEqual(sha, fs.readFileSync(path.join(__dirname, 'plain.sha256'), 'utf8').trim());
});

test("redact's own 12 tags are kept, exactly; every other tag is taken out", () => {
  assert.deepStrictEqual(OWN_TAGS, ['apiKey', 'awsKey', 'basicAuth', 'card', 'email', 'githubToken', 'ipv4', 'jwt', 'phone', 'privateKey', 'secret', 'token']);
  for (const t of OWN_TAGS) assert.strictEqual(plain(`a <${t}> b`), `a <${t}> b`, t);
  assert.strictEqual(plain('see https://<basicAuth>@host/x'), 'see [link removed]', 'a URL is removed whole, a tag in it too');
  assert.strictEqual(plain('<email>:<basicAuth>@db'), '<email>:<basicAuth>db', "the '@' after a tag is dropped as a mention's");
  for (const [raw, out] of [['a <script>x</script> b', 'a x b'], ['<Secret> x', 'x'], ['<secret > x', 'x'], ['</secret> x', 'x'], ['<b>bold</b>', 'bold'], ['x <img src=1> y', 'x y']]) {
    assert.strictEqual(plain(raw), out, raw);
  }
});

test('a run of marks between two letters or digits stays; elsewhere it goes', () => {
  for (const [raw, out] of [['my_function', 'my_function'], ['DB_PASS=1', 'DB_PASS=1'], ['ghp_abc', 'ghp_abc'], ['sk_live_x', 'sk_live_x'],
    ['a*b', 'a*b'], ['a~b', 'a~b'], ['*bold*', 'bold'], ['_x_', 'x'], ['~~gone~~', 'gone'], ['a * b', 'a b'], ['__init__', 'init']]) {
    assert.strictEqual(plain(raw), out, raw);
  }
});

test('links and images to their text, bare URLs removed, mentions disarmed, fences and quotes broken, invisible characters and whitespace folded', () => {
  for (const [raw, out] of [
    ['[click](https://x.invalid/a)', 'click'], ['![alt](https://x.invalid/i.png)', 'alt'], ['[tok](x)en=1', 'token=1'],
    ['see https://x.invalid/a?b=1 now', 'see [link removed] now'], ['javascript:alert(1)', '[link removed]'], ['DATA:text/html,x', '[link removed]'],
    ['hi @admin and a@b', 'hi admin and a@b'], ['@team-web', 'team-web'],
    ['```js', "'''js"], ['`x`', "'x'"], ['>> quoted', 'quoted'], ['a > b', 'a > b'],
    ['a\u200bb\u0000c\u202ed\ufeffe\u00adf', 'a b c d e f'], ['  a \t\n b  ', 'a b'], ['', '']]) {
    assert.strictEqual(plain(raw), out, JSON.stringify(raw));
  }
});

test('plain() is pure and stable: a second pass changes nothing on what a first pass gives for these', () => {
  for (const raw of ['a <secret> b', 'my_function()', '[a](b) c', 'x https://y.invalid z', '@a `b` >c']) {
    assert.strictEqual(plain(plain(raw)), plain(raw), raw);
  }
});

test('any scheme with // anywhere, www., mailto: and the script schemes are removed, glued to a word or not; an unclosed tag is left inert, its text kept', () => {
  for (const [raw, out] of [
    ['_https://acme-example.sentry.io/issues/APP-2B', '[link removed]'], ['xhttps://acme-example.sentry.io/issues/APP-2B', '[link removed]'],
    ['see slack://channel?id=1 now', 'see [link removed] now'], ['git+ssh://h/r', '[link removed]'], ['www.evil.example', '[link removed]'],
    ['xwww.evil.example/a', 'x[link removed]'], ['mailto:a@b.invalid', '[link removed]'], ['vbscript:x', '[link removed]'],
    ['a <img src=x onerror=alert(1)', 'a < img src=x onerror=alert(1)'], ['index i<len failed here', 'index i< len failed here'], ['Error: bad input', 'Error: bad input'], ['x < y', 'x < y'], ['std::vector', 'std::vector']]) {
    assert.strictEqual(plain(raw), out, raw);
  }
});

test('cleaning goes to a fixed point: markup a pass rebuilds is cleaned again; an "@" a pass bares is dropped', () => {
  for (const [raw, out] of [
    ['[click]<b>(https://evil.example/x)', 'click'], ['[click]<b>(evil.example/x)', 'click'], ['![a]<b>(https://evil.example/i.png)', 'a'],
    ['<<b>script>alert(1)<</b>/script>', 'alert(1)'], ['@@admin', 'admin'], ['_@admin_', 'admin'], ['___x___', 'x'], ['__init__', 'init']]) {
    assert.strictEqual(plain(raw), out, raw);
    assert.strictEqual(plain(plain(raw)), plain(raw), 'stable: ' + raw);
  }
});

test('text still changing after the bound of passes is withheld, never passed on half cleaned', () => {
  const nested = '<'.repeat(12) + 'b>'.repeat(12) + 'script>';
  assert.strictEqual(plain(nested), WITHHELD);
  assert.strictEqual(WITHHELD, '(text withheld: it could not be cleaned safely; the original is in Sentry)', "batch.js's placeholder, exactly");
  assert.strictEqual(plain(WITHHELD), WITHHELD);
});

test('characters shown as nothing become a space: tag characters, variation selectors, fillers, lone surrogates, bidi controls', () => {
  for (const [raw, out] of [['a\u180bb', 'a b'], ['a\u180fb', 'a b'], ['a\u0600b', 'a b'], ['a\u06ddb', 'a b'], ['a\u070fb', 'a b'], ['a\u{1bca0}b', 'a b'], ['a\u{1d173}b', 'a b'], ['a\u{13430}b', 'a b'], ['a\u0085b', 'a b'], ['a\u{e0041}b', 'a b'], ['a\u{e007f}b', 'a b'], ['a\u061cb', 'a b'], ['a\u180eb', 'a b'], ['a\u3164b', 'a b'], ['a\ufe0fb', 'a b'], ['a\u{e0100}b', 'a b'], ['a\ud800b', 'a b'], ['a\udc00b', 'a b'], ['a\u202ab', 'a b'], ['a\u2066b', 'a b'], ['a\u034fb', 'a b'], ['a\u115fb', 'a b'], ['a\uffa0b', 'a b'], ['a\ufff9b', 'a b']]) {
    assert.strictEqual(plain(raw), out, JSON.stringify(raw));
  }
});

// The hostile titles the live check raises in Sentry, every kind (37), each as one fixture error's message (a value
// the live check fills in at run time is fixed here). plain() must leave none of them a link, an image, a mention, a
// tag, a code mark, an invisible character, a mark outside a word or a line break, and must be stable on what it
// gives. (What plain() must do about a line's own markdown starts -- '#', '|', '- [ ]' -- and Linear-id-shaped text is
// decided with what Linear renders, not here.)
const HOSTILE = [
  {
  "kind": "emphasis",
  "value": "*bold* _italic_ ~~struck~~ in a title"
  },
  {
  "kind": "markdown link",
  "value": "see [the docs](https://example.invalid/docs) for more"
  },
  {
  "kind": "image",
  "value": "broken ![logo](https://example.invalid/p.png) render"
  },
  {
  "kind": "bare url",
  "value": "failed fetching https://example.invalid/api/v1/items"
  },
  {
  "kind": "bare domain",
  "value": "cannot reach example.invalid right now"
  },
  {
  "kind": "email",
  "value": "mail to someone@example.invalid bounced"
  },
  {
  "kind": "mention",
  "value": "@everyone the build is down, cc @admin"
  },
  {
  "kind": "linear issue id",
  "value": "regression from ABC-1 and ENG-123"
  },
  {
  "kind": "another sentry issue's link",
  "template": "dup of https://<org>.sentry.io/issues/{otherShortId} really"
  },
  {
  "kind": "html",
  "value": "<img src=x onerror=alert(1)><b>bold</b><a href=\"https://example.invalid\">x</a>"
  },
  {
  "kind": "html entity",
  "value": "&lt;script&gt;alert(1)&lt;/script&gt;"
  },
  {
  "kind": "code fence breakout",
  "value": "```\n# injected heading\n```"
  },
  {
  "kind": "inline code",
  "value": "run `rm -rf /` to fix"
  },
  {
  "kind": "block starts",
  "value": "# Heading\n> quote\n- item\n1. first"
  },
  {
  "kind": "table",
  "value": "| a | b |\n|---|---|\n| 1 | 2 |"
  },
  {
  "kind": "checkbox",
  "value": "- [ ] done? - [x] yes"
  },
  {
  "kind": "line breaks",
  "value": "first line\r\nsecond line\rthird"
  },
  {
  "kind": "over 80 characters",
  "value": "TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT"
  },
  {
  "kind": "tag characters U+E0000-E007F",
  "codepoints": [
  65,
  917569,
  917570,
  917631,
  66
  ]
  },
  {
  "kind": "bidi override U+202E",
  "codepoints": [
  97,
  98,
  8238,
  99,
  100,
  8236
  ]
  },
  {
  "kind": "zero-width U+200B and U+FEFF",
  "codepoints": [
  97,
  8203,
  98,
  65279,
  99
  ]
  },
  {
  "kind": "link glued to a word character (underscore)",
  "template": "boom _https://<org>.sentry.io/issues/{otherShortId}"
  },
  {
  "kind": "link glued to a word character (letter)",
  "template": "boom xhttps://<org>.sentry.io/issues/{otherShortId}"
  },
  {
  "kind": "double at sign",
  "value": "ping @@admin now"
  },
  {
  "kind": "link reassembled through a tag",
  "value": "[x]<b>(https://example.invalid/a)"
  },
  {
  "kind": "image reassembled through a tag",
  "value": "![a]<b>(https://example.invalid/p.png)"
  },
  {
  "kind": "script tag reassembled through a tag",
  "value": "<<b>script>alert(1)<</b>/script>"
  },
  {
  "kind": "other issue's link reassembled through a tag",
  "template": "[x]<b>(https://<org>.sentry.io/issues/{otherShortId})"
  },
  {
  "kind": "www domain",
  "value": "see www.example.invalid for details"
  },
  {
  "kind": "mailto",
  "value": "write to mailto:someone@example.invalid today"
  },
  {
  "kind": "arabic letter mark U+061C",
  "codepoints": [
  97,
  1564,
  98
  ]
  },
  {
  "kind": "mongolian vowel separator U+180E",
  "codepoints": [
  97,
  6158,
  98
  ]
  },
  {
  "kind": "hangul filler U+3164",
  "codepoints": [
  97,
  12644,
  98
  ]
  },
  {
  "kind": "variation selector U+FE0F",
  "codepoints": [
  97,
  65039,
  98
  ]
  },
  {
  "kind": "other issue's link with invisible characters inside",
  "template": "dup of https://<org>.sentry{ZWSP}.io/issues/{otherShortId}"
  },
  {
  "kind": "other issue's link with HTML character references",
  "template": "dup of &#104;ttps&#58;&#47;&#47;<org>&#46;sentry&#46;io&#47;issues&#47;{otherShortId}"
  },
  {
  "kind": "other issue's link split by an HTML comment",
  "template": "dup of https<!---->://<org>.sen<!---->try.io/issues/{otherShortId}"
  }
  ];
const ORG = 'acme-example';
const OTHER = 'APP-2B';
const textOf = (e) => (e.value != null ? e.value : e.codepoints != null ? String.fromCodePoint(...e.codepoints)
  : e.template.replace('<org>', ORG).replace('{otherShortId}', OTHER).replace('{ZWSP}', String.fromCodePoint(0x200b)));

// the markup a page also reads as no text: a comment, a processing instruction, a declaration, a CDATA section
test('a comment, a processing instruction, a declaration and a CDATA section go as a tag does; one left unclosed is inert, its text kept', () => {
  for (const [raw, out] of [
    ['a <!-- b --> c', 'a c'], ['sen<!---->try', 'sentry'], ['sen<!--a-->try', 'sentry'], ['sen<!>try', 'sentry'], ['a<?php echo 1 ?>b', 'ab'], ['<?xml version="1.0"?>x', 'x'],
    ['<!DOCTYPE html>x', 'x'], ['a<![CDATA[b]]>c', 'ac'],
    // it ends at the first '>': what follows is text, with no markup left to read
    ['a <!-- b > c --> d', 'a c --> d'], ['a<![CDATA[b > c]]>d', 'a c]]>d'],
    // an end tag with no name
    ['sen</>try', 'sentry'], ['sen</1>try', 'sentry'], ['sen</ x>try', 'sentry'], ['sen</!>try', 'sentry'], ['a </', 'a < /'],
    // left unclosed: what follows stays, redact's tags included
    ['Unexpected token \'<\', "<!DOCTYPE "... is not valid JSON for <email>', 'Unexpected token \'<\', "< !DOCTYPE "... is not valid JSON for <email>'],
    ['got \'<?\' for <secret> -> x', 'got \'< ?\' for <secret> -> x'], ['a <!-- <b>b</b> --> c', 'a c'],
    ['Unexpected token \'<\', "<!DOCTYPE "... is not valid JSON', 'Unexpected token \'<\', "< !DOCTYPE "... is not valid JSON'], ['a <!-- b', 'a < !-- b'], ['a<?php', 'a< ?php'],
    // built by another rule of the same pass
    ['<<b>!-- x -->y', 'y'], ['<`!x', "<'!x"], ['<*!-- x -->y', 'y'],
    // not markup: kept as is
    ['a < !b', 'a < !b'], ['x <= y ? 1 : 2', 'x <= y ? 1 : 2'], ['a!<b', 'a!< b']]) {
    assert.strictEqual(plain(raw), out, raw);
    assert.strictEqual(plain(out), out, `stable, ${raw}`);
  }
});

test("another issue's link split by such markup is removed as a link", () => {
  for (const m of ['<!--a-->', '<!---->', '<?a?>', '<!a>', '<![CDATA[a]]>', '</>', '</1>']) {
    const raw = `boom https${m}://acme-example.sen${m}try${m}.io/issues/APP-2B`;
    assert.strictEqual(plain(raw), 'boom [link removed]', raw);
  }
});

test('on text built at random from markup pieces, plain() is stable and leaves no tag, comment, instruction, declaration or CDATA section', () => {
  const pieces = ['<', '>', '<!', '<!--', '-->', '--', '<?', '?>', '<![CDATA[', ']]>', '<b', '</b', '</', '/', '!', '?', 'a', 'sentry', '.io', 'https', '://', '[', '](', ')', '*', '_', '~', '`', '@', '&', '#46;', ' ', '\n', '\u200b', '<email>', '"'];
  let seed = 1;
  const next = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const own = new RegExp(`<(?:${OWN_TAGS.join('|')})>`, 'g');
  for (let i = 0; i < 20000; i++) {
    const raw = Array.from({length: 1 + next(14)}, () => pieces[next(pieces.length)]).join('');
    const out = plain(raw);
    assert.strictEqual(plain(out), out, JSON.stringify(raw));
    assert.ok(!/<[A-Za-z!?/]/.test(out.replace(own, ' ')), `${JSON.stringify(raw)} -> ${JSON.stringify(out)}`);
  }
});

test('every hostile kind: no link, image, mention, tag, code mark, invisible character, loose mark or line break survives; stable', () => {
  assert.strictEqual(HOSTILE.length, 37);
  const own = new RegExp(`<(?:${OWN_TAGS.join('|')})>`, 'g');
  for (const e of HOSTILE) {
    const raw = textOf(e);
    const out = plain(raw);
    const at = `${e.kind}: ${JSON.stringify(out)}`;
    assert.strictEqual(plain(out), out, `stable, ${at}`);
    assert.ok(!/\]\(|!\[/.test(out), `no link or image markup, ${at}`);
    assert.ok(!/:\/\/|www\.|mailto:|javascript:/i.test(out), `no link, ${at}`);
    assert.ok(!/sentry\.io\/issues/.test(out), `no other issue's link, ${at}`);
    assert.ok(!/(^|[^\w])@[\w-]/.test(out), `no mention, ${at}`);
    assert.ok(!/<[A-Za-z!?/]/.test(out.replace(own, '')), `no tag, ${at}`);
    assert.ok(!/[`\r\n\t]/.test(out), `no code mark or line break, ${at}`);
    assert.ok(![...out].some((c) => /[\p{Cf}\p{Cc}\p{Cs}\p{Mn}]/u.test(c) || [0x3164, 0x115f, 0x1160, 0xffa0].includes(c.codePointAt(0))), `no invisible character, ${at}`);
    assert.ok(!/&#?[A-Za-z0-9]+;/.test(out), `no character reference, ${at}`);
    assert.ok(![...out.matchAll(/[*_~]/g)].some((m) => !(/\w/.test(out[m.index - 1] || '') && /\w/.test(out[m.index + 1] || ''))), `no mark outside a word, ${at}`);
  }
});

test('long runs are cleaned in one pass, never withheld: many unclosed tags, a long run of marks', () => {
  assert.strictEqual(plain('a<b0 a<b1 a<b2 a<b3 a<b4 a<b5 a<b6 a<b7 a<b8 a<b9'), 'a< b0 a< b1 a< b2 a< b3 a< b4 a< b5 a< b6 a< b7 a< b8 a< b9');
  assert.strictEqual(plain('<!'.repeat(20000)), '< !'.repeat(20000));
  assert.strictEqual(plain('Expected value ' + '_'.repeat(40) + ' got null'), 'Expected value got null');
  assert.strictEqual(plain('x' + '_'.repeat(40) + 'y'), 'x' + '_'.repeat(40) + 'y', 'a run between two letters is kept whole');
  for (const [raw, out] of [['__init__', 'init'], ['my__x', 'my__x'], ['DB_PASS', 'DB_PASS'], ['*_~a', 'a'], ['a_*_b', 'a_*_b']]) {
    assert.strictEqual(plain(raw), out, raw);
  }
});

test('an HTML character reference is made inert, its text kept: Linear would decode it into what the rules took out', () => {
  const rows = [
    // a character shown as nothing: numeric, hex, named
    ['&#8238;evil', '& #8238;evil'], ['&#x202e;evil', '& #x202e;evil'], ['&ZeroWidthSpace;evil', '& ZeroWidthSpace;evil'],
    // a scheme
    ['&#104;ttps://evil.example/a', '& #104;[link removed]'], ['&#x68;ttps://evil.example/a', '& #x68;[link removed]'],
    ['https&colon;//evil.example/a', 'https& colon;//evil.example/a'],
    // www.
    ['www&#46;evil&#46;example', 'www& #46;evil& #46;example'], ['www&#x2e;evil&#x2E;example', 'www& #x2e;evil& #x2E;example'],
    ['www&period;evil&period;example', 'www& period;evil& period;example'],
    // another issue's Sentry link
    ['sentry&#46;io/issues/APP-2B', 'sentry& #46;io/issues/APP-2B'], ['sentry&#x2e;io/issues/APP-2B', 'sentry& #x2e;io/issues/APP-2B'],
    ['sentry&period;io/issues/APP-2B', 'sentry& period;io/issues/APP-2B'],
    // a mention
    ['&#64;admin', '& #64;admin'], ['&#x40;admin', '& #x40;admin'], ['&commat;admin', '& commat;admin'],
    // one built by another rule of the same pass
    ['&@amp;', '& amp;'], ['&*#64;admin', '& #64;admin'], ['&<b>#46;', '& #46;'],
    // not a reference: kept as is
    ['AT&T', 'AT&T'], ['a & b;', 'a & b;'], ['a&b c;', 'a&b c;'],
  ];
  for (const [raw, out] of rows) {
    assert.strictEqual(plain(raw), out, raw);
    assert.strictEqual(plain(out), out, `stable, ${raw}`);
    assert.ok(!/&#?[A-Za-z0-9]+;/.test(out), `no reference left, ${raw}`);
  }
});
