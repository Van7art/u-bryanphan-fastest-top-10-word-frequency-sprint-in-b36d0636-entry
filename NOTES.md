# Notes — Fastest Top-10 Word Frequency Sprint in Node

Task: read ASCII text (lowercase a-z words, whitespace-separated) from
`/input/<id>.in`, write the top-10 words by frequency to `/output/<id>.out`
as `<word> <count>` lines, count descending then word ascending, all words
when fewer than 10 are unique. No `/input` → stdin to stdout. Ranked on
least CPU, so the counting loop is the whole game.

## Three variants considered (benchmarked locally)

Synthetic corpus: 22.1 MB, 3,000,000 words, Zipf-skewed over a generated
vocabulary (1,660 distinct words after collisions), Node v24, mean of 2 runs
after a warm-up run:

| Variant | Approach | ms/run |
|---|---|---|
| A | `text.split(/\s+/)` + `Map` counting | 918 |
| B | `text.match(/[a-z]+/g)` + `Map` counting | 864 |
| C | `text.split(' ')` + null-prototype object | 889 |
| D (chosen) | single Buffer pass + open-addressing hash table keyed on the word's bytes in the input buffer | 145 |

Variants A–C all allocate a string per word occurrence (3M strings) plus a
giant intermediate array; that allocation and GC work dominates. Variant D
never decodes the input, never splits it, and allocates nothing per
occurrence: each word is hashed while scanning its bytes, then probed in a
typed-array table that stores only start offset, length, count and hash.
A repeat costs one hash, usually one probe, and one short byte compare
against the first occurrence's bytes still sitting in the buffer.

## Chosen design (variant D)

- One pass over the raw `Buffer`. Separators are skipped with the
  `(byte | 32)` fold trick: for ASCII, the result is in 97..122 exactly for
  letters, so A-Z folds onto a-z for free and a stray capital cannot split
  or duplicate a word.
- Hash: `h = h*31 + foldedByte` accumulated during the scan (no second pass
  over the word). Linear probing; table grows x2 past 70% load, reinserting
  by stored hash without rescanning bytes.
- Initial capacity scales with input size (`cap < n/256`, capped at 2^20,
  floor 1024) so small inputs stay tiny and large ones rarely rehash.
- Top-10 selection scans the table once with a bounded 10-slot insertion
  list ordered by count desc, then word asc (bytewise on folded letters).
  Once 10 slots are full, almost every entry is rejected by one comparison
  against 10th place; the vocabulary is never fully sorted, which matters
  when the unique count is huge.
- Output strings are materialised only for the final ≤10 words.
- Driver: every `/input/*.in` (sorted) → `/output/<id>.out`, creating
  `/output` if needed; otherwise stdin → stdout for local tests.

## Local verification

- Sample: `beta alpha beta gamma alpha beta\ndelta alpha\n` →
  `alpha 3 / beta 3 / delta 1 / gamma 1` (exact match, tie broken by word).
- Edge cases checked: empty input (empty output), single word, exactly 10
  and 11 unique words (11th dropped, tie at the cut resolved by word asc),
  tabs/CRLF/multiple spaces, no trailing newline, uppercase folding.
- Cross-checked against a naive split+Map reference on randomised corpora
  (several seeds, vocabularies up to 50k distinct words) — outputs identical.
- Benchmark of the shipped `main.mjs` end-to-end (process start + stdin read
  + count + write) on a 22.7 MB / 3M-word corpus: 343–393 ms over 3 runs;
  the counting core itself measured ~145 ms/run in the variant benchmark
  above.
- Entrypoint fix: the first submission was rejected because the snapshot had
  no `main.ts` at the root (the bounty text names `main.mjs`, but the
  deliverables/grader require `main.ts`). `main.ts` now sits at the root with
  the identical byte-hash top-10 program (only type annotations added), so
  `node main.ts` runs the same counter; `main.mjs` is kept unchanged.
