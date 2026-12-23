"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { ask, lt, routeOptionsFor, type AskReply, type CampusBundle, type Room } from "@campusnav/core";
import { formatCountdownText, formatDate, formatDistance, formatClock, type MessageKey } from "@campusnav/i18n";
import { Gate } from "@/components/Gate";
import { Icon } from "@/components/Icon";
import { I } from "@/components/icons";
import { LectureCard } from "@/components/LectureCard";
import { PrayerCard } from "@/components/PrayerCard";
import { resultHref, useResultText } from "@/components/SearchBox";
import { Badge, Button, ButtonLink, PageTitle, Row } from "@/components/ui";
import { lookup } from "@/lib/lookup";
import { useApp } from "@/lib/store";

/** Ready-made questions. They go through the same parser as typed ones. */
const STUDENT_Q: { key: MessageKey; icon: string }[] = [
  { key: "ask.next", icon: I.timetable },
  { key: "ask.free", icon: I.hall },
  { key: "ask.toilet", icon: I.toilet },
  { key: "ask.prayerRoom", icon: I.prayer },
  { key: "ask.tomorrow", icon: I.timetable },
  { key: "ask.open", icon: I.building },
];
const VISITOR_Q: { key: MessageKey; icon: string }[] = [
  { key: "ask.toilet", icon: I.toilet },
  { key: "ask.prayerRoom", icon: I.prayer },
  { key: "ask.open", icon: I.building },
  { key: "ask.prayer", icon: I.prayer },
];

/**
 * Ask: questions in English, Kurdish or Arabic, answered on the phone from the
 * campus data (works offline). Nothing is generated; every answer is a lookup.
 */
export default function AssistantPage() {
  return (
    <Suspense>
      <Gate>{(bundle) => <Ask bundle={bundle} />}</Gate>
    </Suspense>
  );
}

function Ask({ bundle }: { bundle: CampusBundle }) {
  const { t, prefs, start, student } = useApp();
  const initial = useSearchParams().get("q");
  const [q, setQ] = useState("");
  const [log, setLog] = useState<{ id: number; q: string; reply: AskReply }[]>([]);
  const latest = useRef<HTMLDivElement>(null);
  const canSeeTimetable = student.access.kind !== "visitor";

  const send = (question: string) => {
    const text = question.trim().slice(0, 300);
    if (!text) return;
    const reply = ask(text, bundle, {
      now: new Date(),
      canSeeTimetable,
      groupId: prefs.groupId,
      startNodeId: start?.nodeId,
      routeOptions: routeOptionsFor(prefs.accessible ? "step_free" : "shortest"),
      gender: prefs.facilityGender,
    });
    setLog((l) => [...l, { id: (l.at(-1)?.id ?? 0) + 1, q: text, reply }]);
    setQ("");
  };

  // A question handed over from the search box is asked once, on arrival.
  const asked = useRef(false);
  useEffect(() => {
    if (!initial || asked.current) return;
    asked.current = true;
    send(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);
  useEffect(() => {
    // Show the question with the top of its answer, not the end of a long list.
    if (log.length) latest.current?.scrollIntoView({ block: "start" });
  }, [log.length]);

  return (
    <div className="max-w-2xl">
      <PageTitle>{t("assistant.title")}</PageTitle>
      {log.length === 0 ? <p className="text-muted mb-4">{t("ask.intro")}</p> : null}
      <div className="flex flex-col gap-4" aria-live="polite" data-testid="ask-log">
        {log.map((x) => (
          <div key={x.id} ref={x === log.at(-1) ? latest : undefined} className="flex flex-col gap-3 scroll-mt-44 md:scroll-mt-32">
            <p className="cn-ask-q" dir="auto">{x.q}</p>
            <div data-testid="ask-reply"><Reply reply={x.reply} bundle={bundle} /></div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 mt-6">
        {(canSeeTimetable ? STUDENT_Q : VISITOR_Q).map((s) => (
          <button key={s.key} type="button" className="cn-chip" onClick={() => send(t(s.key))}>
            <Icon d={s.icon} className="size-4 text-accent" /> {t(s.key)}
          </button>
        ))}
      </div>
      <form
        className="flex gap-2 mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          send(q);
        }}
      >
        <label htmlFor="ask" className="sr-only">{t("assistant.title")}</label>
        <input id="ask" dir="auto" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("assistant.placeholder")} maxLength={300} autoComplete="off" enterKeyHint="send" className="cn-input flex-1 min-w-0 !min-h-12" />
        <Button type="submit" variant="primary" className="!min-h-12">{t("ask.send")}</Button>
      </form>
      <p className="text-xs text-muted mt-2">{t("assistant.offlineNote")}</p>
    </div>
  );
}

function Reply({ reply, bundle }: { reply: AskReply; bundle: CampusBundle }) {
  const { t, prefs } = useApp();
  const text = useResultText(bundle);
  const l = lookup(bundle);
  const loc = prefs.locale;
  const say = (s: string) => <p className="font-medium">{s}</p>;

  const roomRow = (room: Room, meta?: string) => (
    <li key={room.id} className="flex items-center gap-3 px-4 py-3 border-b border-line last:border-0">
      <Link href={`/rooms/${room.id}`} className="min-w-0 flex-1 hover:underline">
        <span className="block font-medium truncate">{room.code} · {lt(room.name, loc)}</span>
        <span className="block text-xs text-muted truncate">{[lt(l.buildings.get(room.buildingId)?.name, loc), lt(l.floors.get(room.floorId)?.name, loc), meta].filter(Boolean).join(" · ")}</span>
      </Link>
      {room.entranceNodeId ? (
        <ButtonLink href={`/navigate?to=${room.id}`} className="!min-h-10 shrink-0" aria-label={`${t("common.navigate")}: ${room.code}`}>
          <Icon d={I.route} className="size-4" /> {t("upnext.go")}
        </ButtonLink>
      ) : null}
    </li>
  );
  const list = (rows: React.ReactNode) => <ul className="cn-panel overflow-hidden mt-3">{rows}</ul>;

  switch (reply.kind) {
    case "class":
      return (
        <div className="space-y-3">
          {say(t(reply.when === "next" ? "ask.r.next" : "ask.r.now", { time: formatCountdownText(loc, reply.seconds ?? 0) }))}
          <LectureCard bundle={bundle} occ={reply.occ} emphasis showDate />
        </div>
      );
    case "no_class":
      return say(t("ask.r.noClass"));
    case "day":
      return reply.classes.length ? (
        <div className="space-y-3">
          {say(t("ask.r.day", { n: reply.classes.length, date: formatDate(loc, reply.date) }))}
          {reply.classes.map((o) => <LectureCard key={`${o.entryId}-${o.startTime}`} bundle={bundle} occ={o} />)}
        </div>
      ) : say(t("ask.r.noDay", { date: formatDate(loc, reply.date) }));
    case "verify":
      return (
        <div className="space-y-3">
          {say(t("ask.r.verify"))}
          <ButtonLink href="/verify" variant="primary">{t("student.verifyCta")}</ButtonLink>
        </div>
      );
    case "free_rooms":
      if (!reply.rooms.length) return say(t(reply.needsLocation ? "ask.r.freeWhere" : "ask.r.noFree"));
      return (
        <div>
          {say(t("ask.r.free"))}
          {list(reply.rooms.map((f) => roomRow(f.room, f.freeUntil ? t("ask.r.until", { time: formatClock(loc, f.freeUntil) }) : t("ask.r.allDay"))))}
          <Link href="/free-rooms" className="inline-block mt-3 text-sm text-accent font-medium">{t("nav.freeRooms")} →</Link>
        </div>
      );
    case "nearest":
      return <div>{say(t("ask.r.nearest"))}{list(reply.rooms.map((r) => roomRow(r.room, formatDistance(loc, r.distanceM))))}</div>;
    case "places":
      if (!reply.rooms.length) return say(t("ask.r.noPlaces"));
      return <div>{say(t("ask.r.places"))}{list(reply.rooms.map((r) => roomRow(r)))}</div>;
    case "open_now":
      return (
        <div>
          {say(t(reply.open.length ? "ask.r.open" : "ask.r.noneOpen"))}
          {reply.open.length ? <div className="mt-2">{reply.open.map((b) => <Row key={b.id} href={`/buildings/${b.id}`} title={lt(b.name, loc)} subtitle={b.code} />)}</div> : null}
          {reply.unknown ? <p className="text-sm text-muted mt-2">{t("ask.r.unknown", { n: reply.unknown })}</p> : null}
        </div>
      );
    case "lecturer": {
      const office = reply.lecturer.officeRoomId ? l.rooms.get(reply.lecturer.officeRoomId) : undefined;
      return (
        <div>
          <Link href={`/lecturers/${reply.lecturer.id}`} className="font-semibold text-lg hover:underline">{lt(reply.lecturer.fullName, loc)}</Link>
          {reply.lecturer.officeHours?.length ? <p className={reply.availableNow ? "text-sm text-[var(--cn-ok)] font-medium" : "text-sm text-muted"}>{t(reply.availableNow ? "ask.r.inOffice" : "ask.r.notInOffice")}</p> : null}
          {office ? list(roomRow(office)) : <p className="text-sm text-muted mt-1">{t("ask.r.noOffice")}</p>}
        </div>
      );
    }
    case "prayer":
      return <PrayerCard bundle={bundle} />;
    case "search": {
      const a = reply.answer;
      if (a.kind !== "results" && a.kind !== "clarify") return say(t(a.kind === "not_found" ? "assistant.notFound" : "assistant.unsupported"));
      return (
        <div>
          {a.kind === "clarify" ? say(t("assistant.clarify")) : null}
          {(a.kind === "clarify" ? a.options : a.results).map((r) => {
            const { title, subtitle } = text(r);
            const href = a.intent.type === "navigate" && r.type === "room" ? `/navigate?to=${r.id}` : resultHref(r);
            return <Row key={`${r.type}-${r.id}`} href={href} title={title} subtitle={subtitle} leading={<Badge>{t(`search.type.${r.type}`)}</Badge>} />;
          })}
        </div>
      );
    }
  }
}
