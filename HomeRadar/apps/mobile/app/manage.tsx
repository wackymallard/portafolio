import { boxStickerName, formatPairingCode, parseBoxSticker, type BoxJoin, type BoxSticker, type BoxUpdate, type KitStatus, type SetupAction, type SetupState } from "@homeradar/core";
import Ionicons from "@expo/vector-icons/Ionicons";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet, TextInput, View } from "react-native";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { CAN_SCAN, Scanner } from "@/components/Scanner";
import { Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { Chip } from "@/editor/ui";
import { useSession } from "@/session/SessionProvider";
import { colors, fontFamily, radii } from "@/theme";

/** Runs one change at a time and keeps what went wrong, next to the button that did it. */
type Run = (action: SetupAction) => Promise<boolean>;

const BOX_STATUS: Record<SetupState["boxes"][number]["status"], { text: string; color: string }> = {
  connected: { text: "Connected", color: colors.ok },
  connecting: { text: "Connecting…", color: colors.muted },
  unreachable: { text: "Can't reach it. Check its power and Wi-Fi.", color: colors.warn },
  wrong_key: { text: "It refused its key. Remove it, then add it again.", color: colors.danger },
};

function useRun(): { run: Run; busy: boolean; error: string | null } {
  const { setup } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run: Run = async (action) => {
    setBusy(true);
    setError(null);
    const answer = await setup(action);
    setBusy(false);
    if (!answer.ok) setError(answer.message || "That didn't work. Try again.");
    return answer.ok;
  };
  return { run, busy, error };
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <Txt color={colors.danger} accessibilityLiveRegion="polite" testID="setup-error">
      {text}
    </Txt>
  ) : null;
}

function Input({ label, ...props }: { label: string } & Omit<React.ComponentProps<typeof TextInput>, "style">) {
  return (
    <TextInput
      placeholder={label}
      accessibilityLabel={label}
      placeholderTextColor={colors.muted}
      autoCorrect={false}
      style={styles.input}
      {...props}
    />
  );
}

/** A button that asks once more before doing it. */
function Remove({ label, hint, onConfirm, disabled }: { label: string; hint: string; onConfirm: () => void; disabled?: boolean }) {
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setAsked(false), 4_000);
    return () => clearTimeout(timer);
  }, [asked]);
  return (
    <Button
      label={asked ? "Tap again to remove" : "Remove"}
      kind="danger"
      compact
      disabled={disabled}
      accessibilityHint={`${label}. ${hint}`}
      onPress={() => {
        if (!asked) return setAsked(true);
        setAsked(false);
        onConfirm();
      }}
    />
  );
}

function Row({ title, lines, color, children, first }: { title: string; lines: { text: string; color?: string }[]; color?: string; children?: ReactNode; first: boolean }) {
  return (
    <View style={[styles.row, !first && styles.divider]}>
      <View style={styles.flex}>
        <View style={styles.title}>
          {color ? <View style={[styles.dot, { backgroundColor: color }]} /> : null}
          <Txt variant="label">{title}</Txt>
        </View>
        {lines.map((line) => (
          <Txt key={line.text} variant="caption" color={line.color}>
            {line.text}
          </Txt>
        ))}
      </View>
      {children}
    </View>
  );
}

/** What the bridge is about to disappear for, so the wait that follows makes sense. */
type Away = { why: "wifi"; ssid: string } | { why: "update" };

function KitWifi({ wifi, onAway }: { wifi: KitStatus["wifi"]; onAway: (away: Away) => void }) {
  const { run, busy, error } = useRun();
  const [changing, setChanging] = useState(false);
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const { join, networks } = wifi;
  const needed = wifi.mode === "own" || wifi.mode === "offline";
  const known = networks.find((n) => n.ssid === ssid);

  if (join?.stage === "joining") {
    return (
      <View style={styles.waiting} testID="wifi-joining">
        <ActivityIndicator color={colors.accent} size="small" />
        <Txt muted style={styles.flex}>
          Joining “{join.ssid}”…
        </Txt>
      </View>
    );
  }
  const go = async () => {
    // Said before asking: the answer can be the last thing that gets through.
    onAway({ why: "wifi", ssid });
    if (await run({ do: "wifi_join", ssid, password })) setChanging(false);
  };
  return (
    <>
      {join?.stage === "failed" ? <Problem text={join.message} /> : null}
      {!needed && !changing ? (
        <View style={styles.row}>
          <Txt muted style={styles.flex} testID="kit-network">
            {wifi.mode === "cable" ? "Connected with a cable" : `On your Wi-Fi${wifi.ssid ? `, “${wifi.ssid}”` : ""}`}
          </Txt>
          <Button label={wifi.mode === "cable" ? "Use Wi-Fi" : "Change Wi-Fi"} kind="ghost" compact onPress={() => setChanging(true)} testID="kit-wifi-change" />
        </View>
      ) : (
        <View style={styles.form} testID="kit-wifi-form">
          <Txt variant="label">{needed ? "First, connect it to your Wi-Fi" : "Which Wi-Fi should it use?"}</Txt>
          {networks.length > 0 ? (
            <View style={styles.chips}>
              {networks.slice(0, 8).map((n) => (
                <Chip key={n.ssid} label={n.ssid} selected={n.ssid === ssid} onPress={() => setSsid(n.ssid)} />
              ))}
            </View>
          ) : null}
          <Input label="Wi-Fi name" value={ssid} onChangeText={setSsid} autoCapitalize="none" maxLength={32} testID="kit-wifi-name" />
          {known && !known.secure ? null : (
            <Input label="Wi-Fi password" value={password} onChangeText={setPassword} autoCapitalize="none" secureTextEntry maxLength={64} testID="kit-wifi-password" />
          )}
          <Problem text={error} />
          <View style={styles.buttons}>
            <Button label="Connect" compact disabled={busy || !ssid.trim()} onPress={() => void go()} testID="kit-wifi-join" />
            {needed ? null : <Button label="Cancel" kind="ghost" compact disabled={busy} onPress={() => setChanging(false)} />}
          </View>
        </View>
      )}
    </>
  );
}

function KitUpdate({ update, online, onAway }: { update: KitStatus["update"]; online: boolean; onAway: (away: Away) => void }) {
  const { run, busy, error } = useRun();
  const { can, stage } = update;
  // The bridge only asks when someone who can install it is looking.
  useEffect(() => {
    if (can && online) void run({ do: "kit_update_check" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [can, online]);
  useEffect(() => {
    if (stage === "downloading" || stage === "restarting") onAway({ why: "update" });
  }, [stage, onAway]);

  const working = {
    downloading: `Updating… ${update.percent}%. Keep it plugged in.`,
    restarting: "Starting the new version…",
    trying: "The new version is running. Checking that it works…",
  };
  return (
    <>
      <View style={styles.row}>
        <Txt variant="caption" style={styles.flex} color={stage === "failed" ? colors.danger : undefined} testID="kit-update">
          {stage in working
            ? working[stage as keyof typeof working]
            : stage === "failed"
              ? update.message
              : online && update.available
                ? `Update ${update.available} is ready. It takes a few minutes, and the map stops meanwhile.`
                : `Version ${update.version ?? "unknown"}`}
        </Txt>
        {online && update.available && (stage === "idle" || stage === "failed") ? (
          <Button label={stage === "failed" ? "Try again" : "Update"} kind="secondary" compact disabled={busy} onPress={() => void run({ do: "kit_update" })} testID="kit-update-start" />
        ) : null}
      </View>
      <Problem text={error} />
    </>
  );
}

/** The kit's Raspberry Pi itself. */
function Kit({ kit, onAway }: { kit: KitStatus; onAway: (away: Away) => void }) {
  return (
    <Card testID="setup-kit">
      <Txt variant="heading">HomeRadar Bridge</Txt>
      <KitWifi wifi={kit.wifi} onAway={onAway} />
      <KitUpdate update={kit.update} online={kit.wifi.mode === "cable" || kit.wifi.mode === "wifi"} onAway={onAway} />
    </Card>
  );
}

function RoomInput({ room, rooms, onChange }: { room: string; rooms: string[]; onChange: (room: string) => void }) {
  return (
    <>
      <Input label="Room it's in" value={room} onChangeText={onChange} maxLength={40} testID="box-room" />
      {rooms.length > 0 ? (
        <View style={styles.chips}>
          {rooms.map((name) => (
            <Chip key={name} label={name} selected={name === room} onPress={() => onChange(name)} />
          ))}
        </View>
      ) : null}
    </>
  );
}

/** A box programmed from ESPHome: its key is typed. */
function AddBox({ box, rooms, onDone }: { box: { name: string; address: string } | null; rooms: string[]; onDone: () => void }) {
  const { run, busy, error } = useRun();
  const [address, setAddress] = useState("");
  const [room, setRoom] = useState("");
  const [key, setKey] = useState("");
  const add = async () => {
    if (await run({ do: "add_box", address: box?.address ?? address, key, room })) onDone();
  };
  return (
    <View style={styles.form} testID="add-box-form">
      <Txt variant="label">{box ? `Add ${box.name}` : "Add a box by its address"}</Txt>
      {box ? null : <Input label="Address, like kitchen-radar.local" value={address} onChangeText={setAddress} autoCapitalize="none" testID="box-address" />}
      <RoomInput room={room} rooms={rooms} onChange={setRoom} />
      <Input label="Key" value={key} onChangeText={setKey} autoCapitalize="none" secureTextEntry testID="box-key" />
      <Txt variant="caption">The key is the 44 characters on the “key:” line of the box's file in ESPHome. It goes to the bridge, and isn't kept on this phone.</Txt>
      <Problem text={error} />
      <View style={styles.buttons}>
        <Button
          label={busy ? "Checking the box…" : "Add box"}
          compact
          disabled={busy || !room.trim() || !key.trim() || (!box && !address.trim())}
          onPress={() => void add()}
          testID="box-add"
        />
        <Button label="Cancel" kind="ghost" compact disabled={busy} onPress={onDone} />
      </View>
    </View>
  );
}

interface Wifi {
  ssid: string;
  password: string;
}

function ScanSticker({ onSticker, onCancel }: { onSticker: (sticker: BoxSticker) => void; onCancel: () => void }) {
  const [link, setLink] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const read = (text: string) => {
    const sticker = parseBoxSticker(text);
    if (sticker) onSticker(sticker);
    else setProblem("That isn't a room box's sticker. It's the square code on the box itself.");
  };
  return (
    <View style={styles.form} testID="scan-sticker">
      <Txt variant="label">{CAN_SCAN ? "Scan the sticker on the box" : "Paste the link from the box's sticker"}</Txt>
      {CAN_SCAN ? <Scanner of="the room box" onCode={read} /> : null}
      <Txt variant="caption">{CAN_SCAN ? "Or paste the link that the phone's own camera shows for it:" : "On an iPhone or Android phone, the app scans it with the camera."}</Txt>
      <Input label="homeradar://box…" value={link} onChangeText={setLink} autoCapitalize="none" secureTextEntry testID="sticker-link" />
      <Problem text={problem} />
      <View style={styles.buttons}>
        <Button label="Next" kind={CAN_SCAN ? "secondary" : "primary"} compact disabled={!link.trim()} onPress={() => read(link)} testID="sticker-next" />
        <Button label="Cancel" kind="ghost" compact onPress={onCancel} />
      </View>
    </View>
  );
}

const JOIN_STEPS: Partial<Record<BoxJoin["stage"], string>> = {
  looking: "Looking for the box over Bluetooth…",
  joining: "Found it. It's joining your Wi-Fi…",
  connecting: "It's on your Wi-Fi. Connecting to it…",
};

/** A kit box: its sticker has the key, and the bridge gives it the Wi-Fi. */
function AddKitBox({
  sticker,
  setup,
  rooms,
  wifi,
  onWifi,
  onDone,
}: {
  sticker: BoxSticker | null;
  setup: SetupState;
  rooms: string[];
  wifi: Wifi;
  onWifi: (wifi: Wifi) => void;
  onDone: () => void;
}) {
  const { run, busy, error } = useRun();
  const [room, setRoom] = useState("");
  // A box can still be listed for a while after it left the Wi-Fi: if it didn't answer, ask for the Wi-Fi after all.
  const [failed, setFailed] = useState(false);
  const { join } = setup;

  if (join) {
    const step = JOIN_STEPS[join.stage];
    return (
      <View style={styles.form} testID={`join-${join.stage}`}>
        <Txt variant="label">{join.name}</Txt>
        {step ? (
          <View style={styles.waiting}>
            <ActivityIndicator color={colors.accent} size="small" />
            <Txt muted style={styles.flex} accessibilityLiveRegion="polite">
              {step}
            </Txt>
          </View>
        ) : null}
        {join.stage === "done" ? <Txt color={colors.ok}>Added. Now hang it where it belongs, and place it on your floor plan.</Txt> : null}
        {join.stage === "failed" ? <Problem text={join.message} /> : null}
        <Problem text={error} />
        <View style={styles.buttons}>
          {join.stage === "failed" && sticker ? (
            <Button label="Try again" compact disabled={busy} onPress={() => void run({ do: "add_kit_box_cancel" }).then(setFailed)} testID="join-again" />
          ) : null}
          <Button
            label={join.stage === "done" ? "Done" : "Cancel"}
            kind={join.stage === "done" ? "primary" : "ghost"}
            compact
            disabled={busy}
            onPress={() => void run({ do: "add_kit_box_cancel" }).then((ok) => ok && onDone())}
            testID="join-close"
          />
        </View>
      </View>
    );
  }
  if (!sticker) return null;

  const name = boxStickerName(sticker.mac);
  const onWifiAlready = !failed && setup.found.some((b) => b.kit && b.name === name);
  return (
    <View style={styles.form} testID="kit-box-form">
      <Txt variant="label">{name}</Txt>
      {onWifiAlready ? (
        <Txt variant="caption">It's on your Wi-Fi already.</Txt>
      ) : (
        <Txt>Plug it in close to the HomeRadar Bridge, just for this. You can hang it in its room afterwards.</Txt>
      )}
      <RoomInput room={room} rooms={rooms} onChange={setRoom} />
      {onWifiAlready ? null : (
        <>
          <Input label="Wi-Fi name" value={wifi.ssid} onChangeText={(ssid) => onWifi({ ...wifi, ssid })} autoCapitalize="none" maxLength={32} testID="wifi-name" />
          <Input
            label="Wi-Fi password"
            value={wifi.password}
            onChangeText={(password) => onWifi({ ...wifi, password })}
            autoCapitalize="none"
            secureTextEntry
            maxLength={64}
            testID="wifi-password"
          />
          <Txt variant="caption">
            Boxes need a 2.4 GHz network. The password goes to the bridge, which passes it to the box over Bluetooth. Only the box keeps it.
          </Txt>
        </>
      )}
      <Problem text={error} />
      <View style={styles.buttons}>
        <Button
          label="Add box"
          compact
          disabled={busy || !room.trim() || (!onWifiAlready && !wifi.ssid.trim())}
          onPress={() => void run({ do: "add_kit_box", ...sticker, room, ...(onWifiAlready ? { ssid: "", password: "" } : wifi) })}
          testID="kit-box-add"
        />
        <Button label="Cancel" kind="ghost" compact disabled={busy} onPress={onDone} />
      </View>
    </View>
  );
}

function updateLine(update: BoxUpdate): { text: string; color?: string } {
  switch (update.stage) {
    case "available":
      return { text: `Update ${update.version} is ready. Takes about a minute.` };
    case "sending":
      return { text: `Updating… ${update.percent}%. Keep it plugged in.`, color: colors.accent };
    case "restarting":
      return { text: "Updated. Starting again…", color: colors.accent };
    case "failed":
      return { text: update.message ?? "The update didn't work.", color: colors.danger };
  }
}

type Adding = { name: string; address: string } | "typed" | "scan" | BoxSticker;

function Boxes({ setup, rooms, scanned }: { setup: SetupState; rooms: string[]; scanned: BoxSticker | null }) {
  const { run, busy, error } = useRun();
  const [adding, setAdding] = useState<Adding | null>(scanned);
  // Kept while this screen is open, so a second box doesn't ask again.
  const [wifi, setWifi] = useState<Wifi>({ ssid: "", password: "" });
  const sticker = adding !== null && typeof adding === "object" && "mac" in adding ? adding : null;
  const done = () => setAdding(null);

  let form: ReactNode = null;
  // Coming back to this screen in the middle of adding a box picks it up again.
  if (setup.join || sticker) form = <AddKitBox key="kit" sticker={sticker} setup={setup} rooms={rooms} wifi={wifi} onWifi={setWifi} onDone={done} />;
  else if (adding === "scan") form = <ScanSticker onSticker={setAdding} onCancel={done} />;
  else if (adding === "typed") form = <AddBox key="typed" box={null} rooms={rooms} onDone={done} />;
  else if (adding && "address" in adding) form = <AddBox key={adding.address} box={adding} rooms={rooms} onDone={done} />;

  return (
    <Card testID="setup-boxes">
      <Txt variant="heading">Room boxes</Txt>
      {setup.boxes.map((box, i) => {
        const updating = box.update?.stage === "sending" || box.update?.stage === "restarting";
        return (
          <Row
            key={box.id}
            first={i === 0}
            title={box.name}
            lines={[{ text: box.room }, ...(updating ? [] : [BOX_STATUS[box.status]]), ...(box.update ? [updateLine(box.update)] : [])]}
          >
            <View style={styles.side}>
              {box.update && !updating ? (
                <Button
                  label={box.update.stage === "failed" ? "Try again" : "Update"}
                  kind="secondary"
                  compact
                  disabled={busy || box.status !== "connected"}
                  onPress={() => void run({ do: "update_box", id: box.id })}
                  testID={`update-${box.id}`}
                />
              ) : null}
              <Remove
                label={`Remove ${box.name}`}
                hint="The bridge forgets the box and its key."
                disabled={busy || updating}
                onConfirm={() => void run({ do: "remove_box", id: box.id })}
              />
            </View>
          </Row>
        );
      })}
      {form ?? (
        <>
          {setup.found.map((box) => (
            <Row key={box.address} first={false} title={box.name} lines={[{ text: "Found on your Wi-Fi" }]}>
              <Button label={box.kit ? "Scan sticker" : "Add"} kind="secondary" compact onPress={() => setAdding(box.kit ? "scan" : box)} testID={`add-${box.name}`} />
            </Row>
          ))}
          {setup.boxes.length === 0 && setup.found.length === 0 ? <Txt muted>No boxes yet. Scan the sticker on one to add it.</Txt> : null}
          <View style={styles.buttons}>
            <Button label="Add a room box" kind="secondary" icon="qr-code-outline" compact onPress={() => setAdding("scan")} testID="add-box-scan" />
            <Button label="It has no sticker" kind="ghost" compact onPress={() => setAdding("typed")} testID="add-box-typed" />
          </View>
        </>
      )}
      <Problem text={error} />
    </Card>
  );
}

function AddPerson({ setup, onDone }: { setup: SetupState; onDone: () => void }) {
  const { run, busy, error } = useRun();
  const [name, setName] = useState("");
  const [typing, setTyping] = useState(setup.capture === null);
  const [key, setKey] = useState("");
  const capture = setup.capture === "idle" ? null : setup.capture;
  const close = () => {
    if (capture) void run({ do: "capture_cancel" });
    onDone();
  };

  if (capture) {
    const device = capture.deviceName ?? "HomeRadar";
    return (
      <View style={styles.form} testID={`capture-${capture.stage}`}>
        {capture.stage === "starting" ? (
          <View style={styles.waiting}>
            <ActivityIndicator color={colors.accent} />
            <Txt muted>Getting Bluetooth ready…</Txt>
          </View>
        ) : null}
        {capture.stage === "waiting" ? (
          <>
            <Txt variant="label">On {capture.name}'s phone, near the HomeRadar Bridge:</Txt>
            <Txt>1. Open Settings, then Bluetooth.</Txt>
            <Txt>2. Wait for “{device}” to show up, and tap it.</Txt>
            <Txt>3. Tap Pair.</Txt>
            <Txt variant="caption">It calls itself a heart rate monitor, because phones list those. If it's not there, turn the phone's Bluetooth off and on.</Txt>
            <View style={styles.waiting}>
              <ActivityIndicator color={colors.accent} size="small" />
              <Txt variant="caption">Waiting for the phone…</Txt>
            </View>
          </>
        ) : null}
        {capture.stage === "done" ? (
          <>
            <Txt color={colors.ok}>{capture.name}'s phone is added.</Txt>
            <Txt>
              Last thing: in the phone's Bluetooth settings, tap the info button beside “{device}” and choose Forget This Device. It isn't needed any
              more.
            </Txt>
          </>
        ) : null}
        {capture.stage === "failed" ? <Problem text={capture.message} /> : null}
        <View style={styles.buttons}>
          {capture.stage === "failed" ? (
            <Button
              label="Try again"
              compact
              disabled={busy}
              onPress={() => void run({ do: "capture_cancel" }).then((ok) => ok && run({ do: "capture_start", name: capture.name }))}
            />
          ) : null}
          <Button label={capture.stage === "done" ? "Done" : "Cancel"} kind={capture.stage === "done" ? "primary" : "ghost"} compact onPress={close} testID="capture-close" />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.form} testID="add-person-form">
      <Input label="Name" value={name} onChangeText={setName} maxLength={40} testID="person-name" />
      {typing ? (
        <>
          <Input label="Phone key" value={key} onChangeText={setKey} autoCapitalize="none" secureTextEntry testID="person-key" />
          <Txt variant="caption">For an iPhone it's the Remote IRK in a Mac's Keychain. It goes to the bridge, and isn't kept on this phone.</Txt>
        </>
      ) : (
        <Txt variant="caption">Next, their phone pairs with the bridge once over Bluetooth, so the room boxes can recognise it. Have it with you, near the bridge.</Txt>
      )}
      <Txt variant="caption">Only add a phone whose owner agrees: this shows which room they're in.</Txt>
      <Problem text={error} />
      <View style={styles.buttons}>
        {typing ? (
          <Button
            label="Add person"
            compact
            disabled={busy || !name.trim() || !key.trim()}
            onPress={() => void run({ do: "add_phone_key", name, key }).then((ok) => ok && onDone())}
            testID="person-add"
          />
        ) : (
          <Button label="Pair their phone" icon="bluetooth" compact disabled={busy || !name.trim()} onPress={() => void run({ do: "capture_start", name })} testID="person-pair" />
        )}
        {setup.capture !== null ? <Button label={typing ? "Use Bluetooth" : "I have a key"} kind="ghost" compact onPress={() => setTyping(!typing)} testID="person-other-way" /> : null}
        <Button label="Cancel" kind="ghost" compact onPress={close} />
      </View>
    </View>
  );
}

function personLine(person: SetupState["people"][number]): string {
  if (!person.hasKey) return "No phone yet: add one under the same name";
  if (person.room) return `In ${person.room}`;
  return person.heardBy.length > 0 ? "Phone heard, working out the room…" : "Phone not heard right now";
}

function People({ setup }: { setup: SetupState }) {
  const { run, busy, error } = useRun();
  const [adding, setAdding] = useState(false);
  // Coming back to this screen in the middle of pairing picks it up again.
  const open = adding || (setup.capture !== null && setup.capture !== "idle");
  return (
    <Card testID="setup-people">
      <Txt variant="heading">People</Txt>
      {setup.people.length === 0 && !open ? <Txt muted>Nobody yet. Until you add someone, everyone is an unnamed dot on the map.</Txt> : null}
      {setup.people.map((person, i) => (
        <Row
          key={person.id}
          first={i === 0}
          title={person.name}
          color={person.color}
          lines={[
            { text: personLine(person) },
            ...(person.heardBy.length > 0 ? [{ text: `Heard by ${person.heardBy.map((h) => `${h.name} (${h.rssi})`).join(", ")}. Nearer 0 is closer.` }] : []),
          ]}
        >
          <Remove
            label={`Remove ${person.name}`}
            hint="Also deletes their activity history and phone key."
            disabled={busy}
            onConfirm={() => void run({ do: "remove_person", id: person.id })}
          />
        </Row>
      ))}
      <Problem text={error} />
      {open ? (
        <AddPerson setup={setup} onDone={() => setAdding(false)} />
      ) : (
        <Button label="Add a person" kind="secondary" icon="person-add-outline" compact onPress={() => setAdding(true)} testID="add-person" />
      )}
    </Card>
  );
}

function Phones({ setup }: { setup: SetupState }) {
  const { run, busy, error } = useRun();
  const owners = setup.devices.filter((d) => d.owner).length;
  return (
    <Card testID="setup-phones">
      <Txt variant="heading">Phones with the app</Txt>
      {setup.requests.map((request) => (
        <View key={request.id} style={styles.request} testID="pair-request">
          <Txt variant="label">{request.label} wants to see your home</Txt>
          <Txt style={styles.code} accessibilityLabel={`Pairing code ${request.code.split("").join(" ")}`}>
            {formatPairingCode(request.code)}
          </Txt>
          <Txt variant="caption">Approve only if that phone shows exactly this code.</Txt>
          <View style={styles.buttons}>
            <Button label="Approve" compact disabled={busy} onPress={() => void run({ do: "approve", id: request.id })} testID="approve" />
            <Button label="Decline" kind="danger" compact disabled={busy} onPress={() => void run({ do: "deny", id: request.id })} />
          </View>
        </View>
      ))}
      {setup.devices.map((device, i) => (
        <Row
          key={device.id}
          first={i === 0}
          title={device.you ? `${device.label} (this phone)` : device.label}
          lines={[{ text: device.screen ? "Wall screen: can only look" : device.owner ? "Can change settings" : "Can see the map" }]}
        >
          <View style={styles.side}>
            {device.screen || device.you ? null : (
              <Button
                label={device.owner ? "Stop changing settings" : "Let it change settings"}
                kind="ghost"
                compact
                disabled={busy}
                onPress={() => void run({ do: "set_owner", id: device.id, owner: !device.owner })}
              />
            )}
            {device.you ? null : (
              <Remove label={`Remove ${device.label}`} hint="It can't see your home any more." disabled={busy} onConfirm={() => void run({ do: "remove_device", id: device.id })} />
            )}
          </View>
        </Row>
      ))}
      <Problem text={error} />
      <Txt variant="caption">
        To add a phone, open HomeRadar on it and tap Pair with bridge. Its request shows up here.
        {owners === 1 ? " Let a second phone change settings too, in case this one is lost." : ""}
      </Txt>
    </Card>
  );
}

export default function ManageScreen() {
  const session = useSession();
  const { watchSetup, startHome, source, pairing, pairingLoaded, homeFloors, bridge, status } = session;

  useEffect(() => {
    watchSetup(true);
    return () => watchSetup(false);
  }, [watchSetup]);

  // Opened straight from the start screen: connect first.
  useEffect(() => {
    if (pairing && source !== "bridge") startHome();
  }, [pairing, source, startHome]);

  const rooms = useMemo(() => [...new Set(homeFloors.flatMap((f) => f.rooms.map((r) => r.name)))].slice(0, 20), [homeFloors]);
  const { box } = useLocalSearchParams<{ box?: string }>();
  const scanned = useMemo(() => (box ? parseBoxSticker(box) : null), [box]);
  const setup = bridge?.setup;
  const [away, setAway] = useState<Away | null>(null);
  const features = status === "live" ? bridge?.features : null;

  let body: ReactNode;
  if (pairingLoaded && !pairing) {
    body = (
      <Card>
        <Txt muted>Pair this phone with your bridge first.</Txt>
        <Button label="Pair with bridge" icon="link-outline" onPress={() => router.replace("/pair")} />
      </Card>
    );
  } else if (features && !features.includes("setup")) {
    body = (
      <Card testID="setup-not-allowed">
        <Txt muted>
          {!features.includes("direct")
            ? "This bridge works with Home Assistant. Add people on its setup page, and room boxes in Home Assistant."
            : bridge?.route === "relay"
              ? "Settings can only be changed at home, on the same Wi-Fi as the bridge."
              : "This phone can see your home but not change settings. Someone whose phone can may allow it, under Set up, then Phones."}
        </Txt>
      </Card>
    );
  } else if (!setup || !features) {
    body = (
      <Card>
        <View style={styles.waiting}>
          <ActivityIndicator color={colors.accent} />
          <Txt muted style={styles.flex}>
            {away?.why === "update" ? "HomeRadar is starting its new version…" : away ? `HomeRadar is moving to “${away.ssid}”…` : (bridge?.error ?? "Connecting to the bridge…")}
          </Txt>
        </View>
        {away ? (
          <Txt testID="kit-away">
            {away.why === "update"
              ? "This takes a few minutes. If the new version doesn't work, it goes back to the one it had."
              : `Put this phone on “${away.ssid}” too, and come back here. If nothing happens in two minutes, join the “HomeRadar” Wi-Fi on the sticker again: it comes back when the name or password was wrong.`}
          </Txt>
        ) : null}
      </Card>
    );
  } else {
    body = (
      <>
        {setup.kit ? <Kit kit={setup.kit} onAway={setAway} /> : null}
        <Boxes key={box ?? ""} setup={setup} rooms={rooms} scanned={scanned} />
        <People setup={setup} />
        <Phones setup={setup} />
        <Card>
          <Txt variant="heading">Your floor plan</Txt>
          <Txt muted>Draw the rooms, then place each box where it hangs. Use the same room names as above.</Txt>
          <View style={styles.buttons}>
            <Button label="Floor plans" kind="secondary" icon="create-outline" compact onPress={() => router.push("/plan")} />
            <Button label="Open the map" kind="secondary" icon="map-outline" compact onPress={() => router.push("/map")} />
          </View>
        </Card>
        <View style={styles.note}>
          <Ionicons name="lock-closed-outline" size={14} color={colors.muted} />
          <Txt variant="caption" style={styles.flex}>
            Changes go straight to the bridge, encrypted, and only work on your home Wi-Fi.
          </Txt>
        </View>
      </>
    );
  }

  return (
    <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen edges={["bottom"]}>{body}</Screen>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 4 },
  divider: { borderTopWidth: 1, borderTopColor: colors.wall, paddingTop: 12 },
  title: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  side: { alignItems: "flex-end", gap: 4 },
  form: { gap: 12, padding: 12, borderRadius: radii.md, backgroundColor: colors.cardRaised },
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  waiting: { flexDirection: "row", alignItems: "center", gap: 12 },
  note: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 8 },
  request: { gap: 8, padding: 12, borderRadius: radii.md, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.cardRaised },
  code: { fontFamily: fontFamily.headingBold, fontSize: 34, lineHeight: 42, letterSpacing: 3, color: colors.text, fontVariant: ["tabular-nums"] },
  input: {
    minHeight: 48,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.wall,
    backgroundColor: colors.background,
    color: colors.text,
    paddingHorizontal: 12,
    fontFamily: fontFamily.body,
    fontSize: 16,
  },
});
