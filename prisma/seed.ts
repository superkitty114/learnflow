/**
 * Seeds a demo account so you can click through LearnFlow before wiring up any
 * API keys. Everything it creates is ordinary user data - no special casing.
 *
 *   npm run db:seed
 *
 * Sign in with demo@learnflow.app / demopassword2026
 */
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const NOTE = `# Action Potentials

## Resting state

The resting membrane potential of a typical neuron sits near **-70 mV**. It is maintained by the
sodium-potassium pump, which exports three Na⁺ for every two K⁺ it imports, and by the membrane's
much greater permeability to potassium than to sodium at rest.

> **Added by LearnFlow —** the pump is electrogenic, but it only accounts for a few millivolts
> directly. Most of the resting potential comes from potassium leak channels letting K⁺ drift out
> until the electrical gradient balances the concentration gradient.

## Depolarisation

When a stimulus brings the membrane to roughly **-55 mV** - the **threshold** - voltage-gated
sodium channels open. Na⁺ rushes inward down its electrochemical gradient and the membrane
potential climbs toward **+30 mV**. This is the rising phase of the spike, and it is
self-reinforcing: depolarisation opens more sodium channels, which depolarises further.

## Repolarisation

Sodium channels inactivate within about a millisecond. Voltage-gated potassium channels, which
opened more slowly, now dominate. K⁺ efflux drives the potential back down, overshooting the
resting value into a brief **hyperpolarisation** before the leak conductances restore -70 mV.

## The refractory period

| Period | Cause | Consequence |
| --- | --- | --- |
| Absolute | Na⁺ channels inactivated | No new spike at any stimulus strength |
| Relative | Membrane hyperpolarised | A stronger-than-normal stimulus is needed |

During the **absolute refractory period** no new action potential can be triggered, because the
sodium channels are inactivated rather than merely closed. This enforces one-way propagation along
the axon and caps the maximum firing rate.

### Likely exam material

- The distinction between an inactivated and a closed sodium channel
- Why the refractory period makes propagation unidirectional
- The order in which the two channel types open and close
`;

const CARDS = [
  ["What is the resting membrane potential of a typical neuron?", "About -70 mV.", "electrophysiology"],
  ["At what membrane potential does threshold usually sit?", "Around -55 mV.", "electrophysiology"],
  ["Which ion channel opens first during depolarisation?", "Voltage-gated sodium channels.", "depolarisation"],
  ["Why is depolarisation self-reinforcing?", "Depolarisation opens more voltage-gated Na⁺ channels, which depolarises the membrane further.", "depolarisation"],
  ["What ends the rising phase of the action potential?", "Inactivation of the voltage-gated sodium channels.", "repolarisation"],
  ["Which ion movement drives repolarisation?", "Potassium efflux through slower voltage-gated K⁺ channels.", "repolarisation"],
  ["Why does the membrane briefly hyperpolarise?", "Potassium channels stay open past the point where the resting potential is reached, so K⁺ keeps leaving.", "repolarisation"],
  ["What distinguishes an inactivated sodium channel from a closed one?", "An inactivated channel cannot reopen until the membrane repolarises, whichever stimulus arrives.", "refractory period"],
  ["Why does the refractory period enforce one-way propagation?", "The stretch of membrane just behind the spike is still inactivated, so the impulse can only travel forward.", "refractory period"],
  ["What sets the maximum firing rate of a neuron?", "The length of the absolute refractory period.", "refractory period"],
];

async function main() {
  const email = "demo@learnflow.app";
  const passwordHash = await bcrypt.hash("demopassword2026", 12);

  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      name: "Demo Student",
      passwordHash,
      emailVerified: new Date(),
      timezone: "Europe/London",
      xp: 240,
      streakCount: 4,
      streakLastDay: new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date()),
      studyMinutes: 320,
    },
  });

  // Start clean so re-seeding is idempotent.
  await prisma.note.deleteMany({ where: { userId: user.id } });
  await prisma.course.deleteMany({ where: { userId: user.id } });

  const course = await prisma.course.create({
    data: { userId: user.id, name: "Neurophysiology", code: "BIO 204", term: "Fall 2026", color: "emerald" },
  });

  const note = await prisma.note.create({
    data: {
      userId: user.id,
      courseId: course.id,
      title: "Action potentials",
      sourceType: "AUDIO",
      status: "READY",
      rawText: NOTE,
      enhanced: NOTE,
      summary:
        "How a neuron's membrane potential swings from -70 mV to +30 mV and back: the resting state, the sodium-driven rising phase, potassium-driven repolarisation, and why the refractory period forces the impulse to travel one way.",
      tags: "neuroscience,membrane,ion channels",
      wordCount: NOTE.split(/\s+/).length,
    },
  });

  await prisma.keyTerm.createMany({
    data: [
      { noteId: note.id, term: "Threshold", definition: "The membrane potential, near -55 mV, at which voltage-gated sodium channels open in numbers large enough to make a spike inevitable.", importance: 3 },
      { noteId: note.id, term: "Absolute refractory period", definition: "The window during which no stimulus can trigger a new action potential, because the sodium channels are inactivated.", importance: 3 },
      { noteId: note.id, term: "Hyperpolarisation", definition: "The brief undershoot below the resting potential caused by potassium channels staying open too long.", importance: 2 },
      { noteId: note.id, term: "Sodium-potassium pump", definition: "An electrogenic pump exporting three Na⁺ per two K⁺ imported, maintaining the gradients the spike spends.", importance: 2 },
    ],
  });

  // Chunk the note so search and the tutor work straight away.
  const sections = NOTE.split(/\n(?=## )/);
  await prisma.noteChunk.createMany({
    data: sections.map((text, index) => ({
      noteId: note.id,
      index,
      heading: (/^#{1,3}\s+(.*)$/m.exec(text)?.[1] ?? "").trim(),
      text: text.trim(),
      tokens: Math.ceil(text.length / 4),
    })),
  });

  const deck = await prisma.deck.create({
    data: {
      userId: user.id,
      noteId: note.id,
      courseId: course.id,
      title: "Action potentials — core recall",
      description: "One fact per card, covering the full spike cycle.",
    },
  });

  for (const [index, [front, back, topic]] of CARDS.entries()) {
    const card = await prisma.flashcard.create({
      data: { deckId: deck.id, userId: user.id, front, back, topic, order: index },
    });
    // Give a few cards review history so the queue isn't uniformly new.
    if (index < 4) {
      await prisma.cardState.create({
        data: {
          cardId: card.id,
          userId: user.id,
          ease: 2.5,
          intervalDays: index === 0 ? 0 : 2,
          repetitions: index === 0 ? 0 : 2,
          learning: index === 0,
          dueAt: new Date(Date.now() - 60 * 60 * 1000), // due now
        },
      });
    }
  }

  console.log(`Seeded ${email} / demopassword2026 — 1 course, 1 note, ${CARDS.length} cards.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
