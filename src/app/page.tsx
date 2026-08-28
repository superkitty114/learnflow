import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { integrations } from "@/lib/env";

const FEATURES = [
  {
    n: "01",
    title: "Record the lecture",
    body: "Hit record in the browser or drop in an existing recording. LearnFlow transcribes it with speaker labels and timestamps, so you can find the moment your lecturer said “this will be on the exam”.",
  },
  {
    n: "02",
    title: "Claude tidies it up",
    body: "Messy speech becomes a structured note: real headings, tables, formulas. Claude also adds the context your lecturer assumed you had — always marked, so you can see what came from the room and what came from the model.",
  },
  {
    n: "03",
    title: "Bring your own files",
    body: "PDFs, slide decks, Word documents, readings. They land in the same note as the recording, so one page holds everything for one lecture.",
  },
  {
    n: "04",
    title: "Get tested properly",
    body: "Not trivia. Questions written to catch the gap between recognising a phrase and understanding an idea — multiple choice, written answers graded against a rubric, and full timed exams.",
  },
  {
    n: "05",
    title: "Flashcards that schedule themselves",
    body: "One fact per card, on the SM-2 spaced repetition schedule. Flip, type your answer, or race the clock in match mode. Cards come back exactly when you're about to forget them.",
  },
  {
    n: "06",
    title: "Watch the hard part explained",
    body: "Pick the topic you can't crack. LearnFlow storyboards an explainer — narration, on-screen labels, every diagram specified shot by shot — and renders it with Higgsfield.",
  },
];

export default async function Landing() {
  const user = await currentUser();
  if (user) redirect("/app");
  const setup = integrations();

  return (
    <main className="mx-auto max-w-6xl px-6 pb-24">
      <header className="flex items-center justify-between py-7">
        <div className="flex items-baseline gap-2.5">
          <span className="font-display text-[22px] font-semibold tracking-tight">LearnFlow</span>
          <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />
        </div>
        <nav className="flex items-center gap-2">
          <Link href="/login" className="btn btn-quiet">
            Sign in
          </Link>
          <Link href="/signup" className="btn btn-ink">
            Create account
          </Link>
        </nav>
      </header>

      {/* Hero. The rule down the left edge echoes a notebook margin. */}
      <section className="rise grid gap-10 border-t border-rule pt-14 md:grid-cols-[1.15fr_0.85fr] md:gap-16">
        <div>
          <p className="eyebrow">For students who record everything and revise nothing</p>
          <h1 className="mt-5 text-[clamp(2.6rem,6vw,4.4rem)] leading-[0.98]">
            Your lectures,
            <br />
            turned into
            <br />
            <span className="relative inline-block">
              <span className="relative z-10">something you'll</span>
              <span
                className="absolute inset-x-0 bottom-1.5 z-0 h-3.5 -skew-x-6"
                style={{ background: "color-mix(in srgb, var(--accent) 22%, transparent)" }}
                aria-hidden
              />
            </span>
            <br />
            actually revise.
          </h1>
          <p className="mt-6 max-w-lg text-[17px] leading-relaxed text-soft">
            Record the class. LearnFlow transcribes it, Claude turns it into clean notes and fills in
            what your lecturer assumed you knew — then builds the quizzes, flashcards and video
            explainers you revise from.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/signup" className="btn btn-primary px-6 py-3 text-[15px]">
              Start free
            </Link>
            <Link href="/login" className="btn btn-ghost px-6 py-3 text-[15px]">
              I have an account
            </Link>
          </div>
          <p className="mt-4 font-mono text-[11px] tracking-wide text-faint">
            NO CARD REQUIRED · YOUR NOTES STAY IN YOUR ACCOUNT
          </p>
        </div>

        {/* A note in progress, as the product's own artefact. */}
        <div className="card ruled relative overflow-hidden p-6">
          <div
            className="absolute inset-y-0 left-9 w-px"
            style={{ background: "color-mix(in srgb, var(--accent) 35%, transparent)" }}
            aria-hidden
          />
          <div className="pl-6">
            <div className="eyebrow">BIO 204 · Lecture 9</div>
            <h3 className="mt-2 font-display text-xl">Action potentials</h3>
            <p className="mt-3 text-sm leading-[1.9] text-soft">
              Depolarisation begins when the membrane reaches its <strong className="text-ink">threshold</strong> near
              −55 mV. Voltage-gated Na⁺ channels open, and the influx drives the spike…
            </p>
            <div
              className="mt-4 border-l-2 px-3 py-2 text-[13px] leading-relaxed"
              style={{ borderColor: "var(--teal)", background: "color-mix(in srgb, var(--teal) 8%, transparent)" }}
            >
              <strong style={{ color: "var(--teal)" }}>Added by LearnFlow —</strong>{" "}
              <span className="text-soft">
                the threshold is not a fixed voltage so much as the point where Na⁺ influx outruns K⁺
                efflux; that's why it shifts with channel availability.
              </span>
            </div>
            <div className="mt-5 flex flex-wrap gap-1.5">
              <span className="chip">12 cards</span>
              <span className="chip">quiz ready</span>
              <span className="chip">3:40 explainer</span>
            </div>
          </div>
        </div>
      </section>

      <section className="mt-24 border-t border-rule pt-12">
        <p className="eyebrow">How it works</p>
        <div className="mt-8 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => (
            <article key={feature.n}>
              <div className="font-mono text-[11px] text-accent">{feature.n}</div>
              <h3 className="mt-2 text-[19px]">{feature.title}</h3>
              <p className="mt-2 text-[14.5px] leading-relaxed text-soft">{feature.body}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="mt-24 grid gap-8 border-t border-rule pt-12 md:grid-cols-[0.9fr_1.1fr]">
        <div>
          <p className="eyebrow">The difference</p>
          <h2 className="mt-4 text-[clamp(1.7rem,3.4vw,2.4rem)]">
            Most study apps summarise. This one teaches.
          </h2>
        </div>
        <div className="space-y-5 text-[15.5px] leading-relaxed text-soft">
          <p>
            A summary is the one thing you don't need — you were in the room. What you need is the
            step the lecturer skipped, the question that finds the hole in your understanding, and a
            schedule that brings a fact back the day before you'd have forgotten it.
          </p>
          <p>
            So every question is grounded in a passage from your own notes and comes with a
            explanation of why each wrong answer was tempting. Every flashcard holds exactly one
            fact. Every AI addition to your notes is labelled, because you should always know whose
            words you're revising.
          </p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            <span className="chip">{setup.ai ? "Claude connected" : "Claude — add a key"}</span>
            <span className="chip">
              {setup.transcription ? `Transcription · ${setup.transcription}` : "Transcription — add a key"}
            </span>
            <span className="chip">{setup.video ? "Higgsfield connected" : "Higgsfield — add a key"}</span>
          </div>
        </div>
      </section>

      <footer className="mt-24 flex flex-col gap-2 border-t border-rule pt-6 text-xs text-faint sm:flex-row sm:items-center sm:justify-between">
        <span>LearnFlow — a study workspace built on Claude.</span>
        <span className="font-mono">Record · Understand · Remember</span>
      </footer>
    </main>
  );
}
