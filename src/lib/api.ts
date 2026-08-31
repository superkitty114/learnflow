import { NextResponse } from "next/server";
import { ZodError, type ZodSchema } from "zod";
import { auth } from "./auth";
import { prisma } from "./prisma";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public detail?: unknown,
  ) {
    super(message);
  }
}

export type Session = { userId: string; email: string };

/** Matches the context object Next passes as a route handler's second argument. */
type RouteContext = { params: Promise<any> };

/** Resolves the caller, rejecting sessions whose email is not confirmed. */
export async function requireSession(): Promise<Session> {
  const session = await auth();
  if (!session?.user?.id) throw new HttpError(401, "Sign in to continue");
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, email: true, emailVerified: true },
  });
  if (!user) throw new HttpError(401, "Sign in to continue");
  if (!user.emailVerified) throw new HttpError(403, "Confirm your email address to continue");
  return { userId: user.id, email: user.email };
}

/**
 * Wraps a route handler: injects the session, converts thrown HttpError/Zod
 * errors into clean JSON, and keeps unexpected errors off the wire.
 */
export function route<T>(
  handler: (ctx: { session: Session; req: Request; params: any }) => Promise<T>,
) {
  return async (req: Request, ctx: RouteContext) => {
    try {
      const session = await requireSession();
      const params = ctx?.params ? await ctx.params : {};
      const result = await handler({ session, req, params });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (error) {
      return errorResponse(error);
    }
  };
}

/** Same as `route` but without an auth requirement. */
export function publicRoute<T>(handler: (ctx: { req: Request; params: any }) => Promise<T>) {
  return async (req: Request, ctx: RouteContext) => {
    try {
      const params = ctx?.params ? await ctx.params : {};
      const result = await handler({ req, params });
      if (result instanceof Response) return result;
      return NextResponse.json(result ?? { ok: true });
    } catch (error) {
      return errorResponse(error);
    }
  };
}

export function errorResponse(error: unknown) {
  if (error instanceof HttpError) {
    return NextResponse.json({ error: error.message, detail: error.detail }, { status: error.status });
  }
  if (error instanceof ZodError) {
    return NextResponse.json(
      { error: "That request wasn't valid", detail: error.issues.map((i) => `${i.path.join(".")}: ${i.message}`) },
      { status: 400 },
    );
  }
  console.error("[api]", error);
  const message = error instanceof Error ? error.message : "Something went wrong";
  return NextResponse.json({ error: message }, { status: 500 });
}

export async function parseBody<S extends ZodSchema>(req: Request, schema: S): Promise<ReturnType<S["parse"]>> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new HttpError(400, "Expected a JSON body");
  }
  return schema.parse(json);
}

/** Ownership guard. Every read of user content goes through one of these. */
export async function ownedNote(userId: string, noteId: string) {
  const note = await prisma.note.findFirst({ where: { id: noteId, userId } });
  if (!note) throw new HttpError(404, "Note not found");
  return note;
}

export async function ownedDeck(userId: string, deckId: string) {
  const deck = await prisma.deck.findFirst({ where: { id: deckId, userId } });
  if (!deck) throw new HttpError(404, "Deck not found");
  return deck;
}

export async function ownedQuiz(userId: string, quizId: string) {
  const quiz = await prisma.quiz.findFirst({ where: { id: quizId, userId } });
  if (!quiz) throw new HttpError(404, "Quiz not found");
  return quiz;
}

export async function ownedVideo(userId: string, projectId: string) {
  const project = await prisma.videoProject.findFirst({ where: { id: projectId, userId } });
  if (!project) throw new HttpError(404, "Video project not found");
  return project;
}
