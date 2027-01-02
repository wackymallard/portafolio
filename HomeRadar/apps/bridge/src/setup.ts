import type { SetupAction, SetupState } from "@homeradar/core";
import type { PairingDesk } from "./approvals";
import type { BoxJoinDesk } from "./boxes/join";
import type { DirectSource } from "./boxes/source";
import type { BoxUpdates } from "./boxes/updates";
import type { HistoryStore } from "./history";
import type { HomeModel } from "./home";
import type { PhoneKeyDesk } from "./phones/capture";
import type { BridgeStore } from "./store";
import type { KitSystem } from "./system";

/**
 * Setting up a standalone bridge from an owner's phone: the setup page's room
 * boxes, people and phones, for a bridge with no screen. ClientHub checks
 * that the phone is an owner on the home network before anything gets here.
 */
export interface SetupOptions {
  store: BridgeStore;
  source: DirectSource;
  model: HomeModel;
  history: HistoryStore | null;
  pairings: PairingDesk;
  phoneKeys: PhoneKeyDesk;
  joins: BoxJoinDesk;
  updates: BoxUpdates;
  /** The Raspberry Pi of a kit; null anywhere else. */
  kit: KitSystem | null;
  /** A phone was removed: disconnect it. */
  deviceRemoved(id: string): void;
  /** A phone may do more, or less, than before: tell it. */
  ownersChanged(): void;
}

const NOWHERE = new Set(["not_home", "unknown", "unavailable"]);

export class BridgeSetup {
  constructor(private readonly options: SetupOptions) {}

  state(deviceId: string | null): SetupState {
    const { store, source, pairings, phoneKeys, joins, updates } = this.options;
    return {
      kit: this.options.kit?.state ?? null,
      boxes: source.boxes.map((b) => ({
        id: b.id,
        name: b.name,
        room: b.room,
        host: b.host,
        status: source.boxStatus(b.id),
        version: source.running(b.id)?.program.version ?? null,
        update: updates.state(b.id),
      })),
      found: source.found().map((b) => ({ name: b.name, address: `${b.address}:${b.port}`, kit: b.kit })),
      join: joins.state,
      people: store.people.map((p) => {
        const state = source.states.get(p.phoneAreaEntity)?.state;
        return {
          id: p.id,
          name: p.name,
          color: p.color,
          hasKey: p.phoneKey !== undefined,
          room: state === undefined || NOWHERE.has(state) ? null : state,
          heardBy: source.heardBy(p.id).map((h) => ({ name: h.name, rssi: Math.round(h.rssi) })),
        };
      }),
      devices: store
        .devices()
        .filter((d) => d.pairedAt !== null)
        .map((d) => ({ id: d.id, label: d.label, screen: d.role === "screen", owner: d.owner === true, you: d.id === deviceId, lastSeenAt: d.lastSeenAt })),
      requests: pairings.list().map((r) => ({ id: r.id, label: r.label, code: r.code })),
      capture: phoneKeys.state,
    };
  }

  /** Throws with words for the phone when it can't be done. */
  async run(action: SetupAction): Promise<void> {
    const { store, source, model, history, pairings, phoneKeys, joins, updates } = this.options;
    switch (action.do) {
      case "add_box":
        await source.addBox(action);
        return;
      case "add_kit_box":
        joins.start(action);
        return;
      case "add_kit_box_cancel":
        joins.cancel();
        return;
      case "update_box":
        updates.start(action.id);
        return;
      case "remove_box":
        await source.removeBox(action.id);
        return;
      case "add_phone_key":
        await source.addPhone(action.name, action.key);
        model.refresh();
        return;
      case "remove_person":
        await store.removePerson(action.id);
        // Their visits go too: history is only for people in the household.
        await history?.forgetPerson(action.id);
        source.phonesChanged();
        model.refresh();
        return;
      case "approve":
        if (!(await pairings.approve(action.id))) throw new Error("That phone stopped waiting. Ask again from it.");
        return;
      case "deny":
        pairings.deny(action.id);
        return;
      case "remove_device":
        this.keepAnOwner(action.id);
        await store.removeDevice(action.id);
        this.options.deviceRemoved(action.id);
        return;
      case "set_owner":
        if (!action.owner) this.keepAnOwner(action.id);
        await store.setOwner(action.id, action.owner);
        this.options.ownersChanged();
        return;
      case "capture_start":
        phoneKeys.start(action.name);
        return;
      case "capture_cancel":
        phoneKeys.cancel();
        return;
      case "wifi_join":
      case "wifi_clear":
        await this.kit.ask(action);
        return;
      case "kit_update_check":
        await this.kit.ask({ do: "update_check" });
        return;
      case "kit_update":
        await this.kit.ask({ do: "update" });
        return;
    }
  }

  private get kit(): KitSystem {
    if (!this.options.kit) throw new Error("This bridge isn't on a HomeRadar card. Change that on the computer it runs on.");
    return this.options.kit;
  }

  /** Without an owner, nobody could set up a bridge that has no screen. */
  private keepAnOwner(id: string): void {
    const owners = this.options.store.devices().filter((d) => d.owner && d.pairedAt !== null);
    if (owners.length === 1 && owners[0]!.id === id) {
      throw new Error("This is the only phone that can change settings. Let another phone do that first.");
    }
  }
}
