/**
 * Tests for the algorithms LearnFlow's study behaviour depends on. These
 * modules are deliberately dependency-free so they can run under Node's
 * built-in test runner with type stripping - no build step, no test framework.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { test, describe } from "node:test";

import { schedule, clampEase, previewInterval } from "../src/lib/sm2.ts";
import { search, tokenize, bestQuote } from "../src/lib/retrieval.ts";
import { renderMarkdown, toPlainText, escapeHtml } from "../src/lib/markdown.ts";
import { chunkText, wordCount, fitToBudget, splitSentences } from "../src/lib/text.ts";

const fresh = { ease: 2.5, intervalDays: 0, repetitions: 0, lapses: 0, learning: true };

describe("SM-2 scheduling", () => {
  test("a failed card returns within minutes and records a lapse", () => {
    const graduated = { ease: 2.5, intervalDays: 30, repetitions: 5, lapses: 0, learning: false };
    const next = schedule(graduated, 0);
    assert.equal(next.lapses, 1);
    assert.equal(next.repetitions, 0);
    assert.equal(next.intervalDays, 0);
    assert.ok(next.dueAt.getTime() - Date.now() < 5 * 60 * 1000);
  });

  test("a new card steps through learning before graduating", () => {
    const first = schedule(fresh, 4);
    assert.equal(first.learning, true, "still learning after one good answer");

    const second = schedule(first, 4);
    assert.equal(second.learning, false, "graduates on the second good answer");
    assert.ok(second.intervalDays >= 1);
  });

  test("intervals grow multiplicatively once graduated", () => {
    const state = { ease: 2.5, intervalDays: 10, repetitions: 3, lapses: 0, learning: false };
    const next = schedule(state, 4);
    assert.ok(next.intervalDays > state.intervalDays * 2, "10 days at ease 2.5 should exceed 20");
  });

  test("ease drifts down on hard answers and up on easy ones, within bounds", () => {
    let state = { ...fresh, learning: false, repetitions: 3, intervalDays: 5 };
    for (let i = 0; i < 20; i += 1) state = schedule(state, 3);
    assert.ok(state.ease >= 1.3, "ease never falls below the 1.3 floor");

    let easy = { ...fresh, learning: false, repetitions: 3, intervalDays: 5 };
    for (let i = 0; i < 20; i += 1) easy = schedule(easy, 5);
    assert.ok(easy.ease <= 3.2, "ease is capped");
    assert.ok(easy.ease > state.ease, "easy answers leave a higher ease than hard ones");
  });

  test("clampEase holds the documented bounds", () => {
    assert.equal(clampEase(0.2), 1.3);
    assert.equal(clampEase(9), 3.2);
  });

  test("interval previews are human readable", () => {
    assert.match(previewInterval(fresh, 1), /^\d+m$/);
    assert.match(previewInterval({ ...fresh, learning: false, repetitions: 4, intervalDays: 40 }, 4), /d|mo|y/);
  });
});

describe("BM25 retrieval", () => {
  const docs = [
    { id: "a", text: "The sodium potassium pump maintains the resting membrane potential near -70 mV." },
    { id: "b", text: "During the absolute refractory period no new action potential can be triggered." },
    { id: "c", text: "Mitochondria produce ATP through oxidative phosphorylation in the cristae." },
  ];

  test("ranks the passage that actually answers the question first", () => {
    const hits = search("what happens during the refractory period", docs);
    assert.equal(hits[0].id, "b");
  });

  test("scores unrelated passages out entirely", () => {
    const hits = search("mitochondria ATP", docs);
    assert.equal(hits[0].id, "c");
    assert.ok(!hits.some((hit) => hit.id === "a"), "membrane passage is not a match for ATP");
  });

  test("stemming matches singular and plural forms", () => {
    assert.deepEqual(tokenize("channels"), tokenize("channel"));
    assert.ok(search("sodium channels", [{ id: "x", text: "voltage-gated sodium channel opens" }]).length > 0);
  });

  test("stop words alone find nothing", () => {
    assert.equal(search("the and of", docs).length, 0);
  });

  test("bestQuote returns the sentence carrying the answer", () => {
    const passage =
      "Neurons are cells. The refractory period prevents backward propagation along the axon. Glia support them.";
    assert.match(bestQuote("refractory period propagation", passage), /refractory period/);
  });
});

describe("markdown rendering", () => {
  test("escapes HTML in note content rather than executing it", () => {
    const html = renderMarkdown('<script>alert("xss")</script>');
    assert.ok(!html.includes("<script>"), "no raw script tag survives");
    assert.ok(html.includes("&lt;script&gt;"));
  });

  test("escapes HTML inside a link label", () => {
    const html = renderMarkdown("[<img onerror=x>](https://example.com)");
    assert.ok(!html.includes("<img"), "the label is escaped, not rendered");
    assert.ok(html.includes('href="https://example.com"'));
  });

  test("refuses non-http link schemes", () => {
    // Only http(s) links become anchors; anything else stays inert text.
    const html = renderMarkdown("[click](javascript:alert(1))");
    assert.ok(!html.includes("<a "), "no anchor is emitted at all");
    assert.ok(!html.includes("href"), "and therefore no href to carry the scheme");

    const data = renderMarkdown("[x](data:text/html,<script>alert(1)</script>)");
    assert.ok(!data.includes("<a "));
    assert.ok(!data.includes("<script>"), "the payload is escaped as text");
  });

  test("renders the structures Claude's notes use", () => {
    const html = renderMarkdown(
      ["# Title", "", "## Section", "", "- one", "- two", "", "1. first", "2. second", "", "> **Added by LearnFlow —** context", "", "| A | B |", "| --- | --- |", "| 1 | 2 |"].join("\n"),
    );
    assert.ok(html.includes("<h1>Title</h1>"));
    assert.ok(html.includes("<h2>Section</h2>"));
    assert.ok(html.includes("<ul>") && html.includes("<li>one</li>"));
    assert.ok(html.includes("<ol>") && html.includes("<li>first</li>"));
    assert.ok(html.includes("<blockquote>") && html.includes("<strong>Added by LearnFlow —</strong>"));
    assert.ok(html.includes("<thead>") && html.includes("<th>A</th>") && html.includes("<td>1</td>"));
  });

  test("code fences are preserved verbatim and not parsed as markdown", () => {
    const html = renderMarkdown("```\n# not a heading\n**not bold**\n```");
    assert.ok(html.includes("<pre><code>"));
    assert.ok(html.includes("# not a heading"));
    assert.ok(!html.includes("<strong>"));
  });

  test("inline emphasis and code", () => {
    const html = renderMarkdown("This is **bold**, this is _italic_, this is `code`.");
    assert.ok(html.includes("<strong>bold</strong>"));
    assert.ok(html.includes("<em>italic</em>"));
    assert.ok(html.includes("<code>code</code>"));
  });

  test("escapeHtml covers every dangerous character", () => {
    assert.equal(escapeHtml(`<>&"'`), "&lt;&gt;&amp;&quot;&#39;");
  });

  test("toPlainText strips syntax for previews", () => {
    assert.equal(toPlainText("## Heading\n\n**bold** and [link](https://x.com)"), "Heading bold and link");
  });
});

describe("chunking", () => {
  test("splits on headings so a citation lands on one section", () => {
    const chunks = chunkText("# A\n\nAlpha body.\n\n# B\n\nBeta body.");
    assert.equal(chunks.length, 2);
    assert.equal(chunks[0].heading, "A");
    assert.equal(chunks[1].heading, "B");
    assert.match(chunks[1].text, /Beta/);
  });

  test("long sections are split into several chunks", () => {
    const long = Array.from({ length: 40 }, (_, i) => `Sentence number ${i} carries some content about neurons.`).join(" ");
    const chunks = chunkText(long, 400);
    assert.ok(chunks.length > 2, "a long passage produces multiple chunks");
    assert.ok(chunks.every((chunk) => chunk.text.length <= 700), "no chunk runs far past the target");
  });

  test("indexes are contiguous from zero", () => {
    const chunks = chunkText("# A\n\nOne.\n\n# B\n\nTwo.\n\n# C\n\nThree.");
    assert.deepEqual(chunks.map((chunk) => chunk.index), [0, 1, 2]);
  });

  test("empty input yields no chunks", () => {
    assert.deepEqual(chunkText("   \n\n  "), []);
  });

  test("wordCount ignores whitespace runs", () => {
    assert.equal(wordCount("  one   two \n three  "), 3);
    assert.equal(wordCount(""), 0);
  });

  test("fitToBudget keeps the head and tail of over-long material", () => {
    const text = `START${"x".repeat(5000)}END`;
    const trimmed = fitToBudget(text, 500);
    assert.ok(trimmed.length < text.length);
    assert.ok(trimmed.startsWith("START"));
    assert.ok(trimmed.endsWith("END"), "conclusions are never dropped");
    assert.match(trimmed, /omitted for length/);
  });

  test("fitToBudget leaves short material untouched", () => {
    assert.equal(fitToBudget("short", 500), "short");
  });

  test("splitSentences breaks on terminators", () => {
    assert.equal(splitSentences("One thing. Two things! Three things?").length, 3);
  });
});
