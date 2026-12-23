"use client";
import { useState } from "react";
import { lt, nearestBuilding, type CampusBundle, type LngLat } from "@campusnav/core";
import { useApp } from "@/lib/store";
import { Button } from "./ui";

/** Further than this from every placed building counts as off campus. */
const OFF_CAMPUS_M = 500;

/** What "Find me" found: the nearest building, and one tap to start routes from its entrance. */
export function GpsNote({ bundle, at }: { bundle: CampusBundle; at: LngLat }) {
  const { t, prefs, setStart } = useApp();
  const [started, setStarted] = useState(false);
  const near = nearestBuilding(bundle.buildings, at);
  if (!near) return <p>{t("gps.private")}</p>;
  if (near.distanceM > OFF_CAMPUS_M) return <p>{t("gps.far")}</p>;
  const place = lt(near.building.name, prefs.locale);
  const floors = new Set(bundle.floors.filter((f) => f.buildingId === near.building.id).map((f) => f.id));
  const entrance = bundle.navNodes.find((n) => n.kind === "building_entrance" && floors.has(n.floorId));
  if (started) return <p className="font-medium">{t("gps.started", { place })}</p>;
  return (
    <div className="space-y-2">
      <p className="font-medium">{t("gps.near", { place })}</p>
      {entrance ? (
        <Button
          variant="primary"
          onClick={() => {
            setStart({ nodeId: entrance.id, source: "manual", at: new Date().toISOString() });
            setStarted(true);
          }}
        >
          {t("gps.start")}
        </Button>
      ) : null}
      <p className="text-xs text-muted">{t("gps.private")}</p>
    </div>
  );
}
