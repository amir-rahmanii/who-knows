import { notFound } from "next/navigation";
import { z } from "zod";
import { RoomShell } from "@/features/room/RoomShell";

type RoomPageProps = {
  params: Promise<{ roomId: string }>;
};

export default async function RoomPage({ params }: RoomPageProps) {
  const { roomId } = await params;
  if (!z.uuid().safeParse(roomId).success) notFound();
  return <RoomShell key={roomId} roomId={roomId} />;
}
