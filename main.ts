// Fastest Top-10 Word Frequency Sprint (Node, zero dependencies).
//
// Contract: read ASCII text from /input/<id>.in (lowercase a-z words separated
// by whitespace), write the 10 most frequent words to /output/<id>.out as
// "<word> <count>" lines, count descending then word ascending; fewer than 10
// unique words writes them all. With no /input directory, read stdin and
// write stdout (local testing).
//
// Least-CPU design (see NOTES.md for the measured variant comparison):
//  - one pass over the raw Buffer, no decoding, no split, no regex, and no
//    string allocation per word occurrence;
//  - an open-addressing hash table keyed directly on the word's bytes inside
//    the input buffer (start offset + length + folded hash), so a repeat of
//    a known word costs one hash, one probe and one short byte compare;
//  - top-10 selection is a bounded insertion into a 10-slot array while
//    scanning the table once — the vocabulary is never fully sorted.
// Uppercase A-Z is folded to lowercase, so the counter also stays correct if
// a stray capital sneaks into an otherwise lowercase corpus.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

// Count words in buf and return the "<word> <count>\n" output text.
function top10(buf: Buffer): string {
  const n = buf.length;
  // Size the table from the input so rehashing is rare, but never allocate a
  // huge table for a tiny input. Four Int32Arrays: start, len, count, hash.
  let cap = 1024;
  while (cap < n / 256 && cap < 1 << 20) cap <<= 1;
  let mask = cap - 1;
  let starts = new Int32Array(cap);
  let lens = new Int32Array(cap);
  let counts = new Int32Array(cap);
  let hashes = new Int32Array(cap);
  let used = 0;

  let i = 0;
  while (i < n) {
    // Skip separators. (c | 32) folds A-Z onto a-z; for ASCII bytes the
    // result lands in 97..122 exactly for letters.
    let c = buf[i] | 32;
    if (c < 97 || c > 122) { i++; continue; }
    const start = i;
    let h = 0;
    while (i < n) {
      c = buf[i] | 32;
      if (c < 97 || c > 122) break;
      h = (h * 31 + c) | 0;
      i++;
    }
    const len = i - start;

    if (used * 10 > cap * 7) {
      // Grow x2 and reinsert by stored hash (no byte rescans needed).
      const oldCap = cap;
      cap <<= 1; mask = cap - 1;
      const ns = new Int32Array(cap), nl = new Int32Array(cap);
      const nc = new Int32Array(cap), nh = new Int32Array(cap);
      for (let k = 0; k < oldCap; k++) {
        if (!counts[k]) continue;
        let p = hashes[k] & mask;
        while (nc[p]) p = (p + 1) & mask;
        ns[p] = starts[k]; nl[p] = lens[k]; nc[p] = counts[k]; nh[p] = hashes[k];
      }
      starts = ns; lens = nl; counts = nc; hashes = nh;
    }

    let p = h & mask;
    for (;;) {
      if (!counts[p]) {
        starts[p] = start; lens[p] = len; counts[p] = 1; hashes[p] = h;
        used++;
        break;
      }
      if (hashes[p] === h && lens[p] === len) {
        const s = starts[p];
        let eq = true;
        for (let k = 0; k < len; k++) {
          if ((buf[s + k] | 32) !== (buf[start + k] | 32)) { eq = false; break; }
        }
        if (eq) { counts[p]++; break; }
      }
      p = (p + 1) & mask;
    }
  }

  // Bounded top-10: keep ts/tl/tc sorted by count desc, then word asc
  // (bytewise on folded letters). Most table entries are rejected by the
  // first comparison against the current 10th place.
  const ts: number[] = [], tl: number[] = [], tc: number[] = [];
  for (let p = 0; p < cap; p++) {
    const count = counts[p];
    if (!count) continue;
    const start = starts[p], len = lens[p];
    if (tc.length === 10) {
      const worst = tc[9];
      if (count < worst) continue;
      if (count === worst && !wordLess(buf, start, len, ts[9], tl[9])) continue;
    }
    let at = tc.length;
    while (at > 0) {
      const prev = tc[at - 1];
      if (prev > count) break;
      if (prev === count && wordLess(buf, ts[at - 1], tl[at - 1], start, len)) break;
      at--;
    }
    ts.splice(at, 0, start); tl.splice(at, 0, len); tc.splice(at, 0, count);
    if (tc.length > 10) { ts.pop(); tl.pop(); tc.pop(); }
  }

  let out = '';
  for (let k = 0; k < tc.length; k++) {
    out += buf.toString('ascii', ts[k], ts[k] + tl[k]).toLowerCase() + ' ' + tc[k] + '\n';
  }
  return out;
}

// True when word a (at aStart/aLen in buf) sorts before word b, bytewise on
// case-folded letters; a strict prefix sorts first.
function wordLess(buf: Buffer, aStart: number, aLen: number, bStart: number, bLen: number): boolean {
  const m = aLen < bLen ? aLen : bLen;
  for (let k = 0; k < m; k++) {
    const a = buf[aStart + k] | 32, b = buf[bStart + k] | 32;
    if (a !== b) return a < b;
  }
  return aLen < bLen;
}

// ------------------------------------------------------------------- driver

if (existsSync('/input')) {
  mkdirSync('/output', { recursive: true });
  for (const name of readdirSync('/input').sort()) {
    if (!name.endsWith('.in')) continue;
    const id = name.slice(0, -3);
    const buf = readFileSync('/input/' + name);
    writeFileSync('/output/' + id + '.out', top10(buf));
  }
} else {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  process.stdout.write(top10(Buffer.concat(chunks)));
}
