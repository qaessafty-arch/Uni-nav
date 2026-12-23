"use client";
import { useEffect, useState } from "react";
import type { CampusBundle } from "@campusnav/core";
import { getDataSource } from "@/lib/config";
import { useApp } from "@/lib/store";

const OPTIONS = ["find_room", "free_room", "changes", "files", "lecturer", "queues"] as const;
const KEY = "campusnav.poll.time-waste";

/** One question, one tap, once per phone. The answer carries no name, account or device id. */
export function PollCard({ bundle }: { bundle: CampusBundle }) {
  const { t } = useApp();
  const [state, setState] = useState<"hidden" | "ask" | "sending" | "thanks" | "failed">("hidden");
  useEffect(() => {
    try {
      if (!localStorage.getItem(KEY)) setState("ask");
    } catch {
      /* storage blocked: we couldn't remember an answer, so don't keep asking */
    }
  }, []);
  if (state === "hidden") return null;
  if (state === "thanks") return <p className="cn-card p-4 text-sm font-medium" role="status" data-testid="poll">{t("poll.thanks")}</p>;
  const answer = async (o: (typeof OPTIONS)[number]) => {
    setState("sending");
    try {
      await (await getDataSource()).submitReport({ universityId: bundle.university.id, category: "feedback_poll", message: `poll:${o}` });
      localStorage.setItem(KEY, o);
      setState("thanks");
    } catch {
      setState("failed");
    }
  };
  return (
    <section className="cn-card p-4" aria-labelledby="poll-title" data-testid="poll">
      <h2 id="poll-title" className="font-semibold">{t("poll.title")}</h2>
      <div className="flex flex-wrap gap-2 mt-3">
        {OPTIONS.map((o) => (
          <button key={o} type="button" className="cn-chip" disabled={state === "sending"} onClick={() => void answer(o)}>
            {t(`poll.${o}`)}
          </button>
        ))}
      </div>
      <p className={state === "failed" ? "text-xs text-danger mt-3" : "text-xs text-muted mt-3"} role={state === "failed" ? "alert" : undefined}>
        {state === "failed" ? t("poll.failed") : t("poll.private")}
      </p>
    </section>
  );
}
