import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { relayHost } from "@homeradar/core";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { planLine } from "@/purchases/describe";
import { useSession } from "@/session/SessionProvider";
import { colors } from "@/theme";

export default function Welcome() {
  const session = useSession();
  const [confirmForget, setConfirmForget] = useState(false);

  const tryDemo = () => {
    session.startDemo();
    router.push("/map");
  };

  const paired = session.pairing;

  const openHouse = () => {
    // Paired: go straight to the live view, even before a plan is drawn, so you
    // can check what the bridge sees on the People and Sensors tabs.
    if (session.hasHomePlan || paired) {
      session.startHome();
      router.push("/map");
    } else {
      router.push("/plan");
    }
  };

  const forget = () => {
    if (!confirmForget) {
      setConfirmForget(true);
      return;
    }
    setConfirmForget(false);
    void session.forgetBridge();
  };

  return (
    <Screen edges={["top", "bottom"]}>
      <View style={styles.hero}>
        <View style={styles.logo}>
          <Ionicons name="radio-outline" size={30} color={colors.accent} />
        </View>
        <Txt variant="display">HomeRadar</Txt>
        <Txt muted style={styles.tagline}>
          See who's home, room by room, on your own floor plan. Everything stays on your home network.
        </Txt>
      </View>

      <Card>
        <Txt variant="heading">Try it first</Txt>
        <Txt muted>A sample house with two pretend people and the odd unknown visitor. No hardware needed.</Txt>
        <Button label="Try demo" icon="play" onPress={tryDemo} testID="try-demo" />
      </Card>

      <Card>
        <Txt variant="heading">My house</Txt>
        <Txt muted>
          {session.hasHomePlan
            ? paired
              ? "Your floor plans are saved on this phone. Positions come live from your bridge."
              : "Your floor plans are saved on this phone. Movement is simulated until you pair the bridge."
            : "Draw your floors on a measured grid, or trace a picture of your plan, then add the rooms and radars."}
        </Txt>
        <Button
          label={session.hasHomePlan || paired ? "Open my house" : "Set up my house"}
          kind="secondary"
          icon="home-outline"
          onPress={openHouse}
          disabled={!session.planLoaded || !session.pairingLoaded}
          testID="my-house"
        />
        {session.hasHomePlan ? (
          <Button label="Edit floor plans" kind="ghost" icon="create-outline" onPress={() => router.push("/plan")} compact />
        ) : null}
      </Card>

      <Card>
        <Txt variant="heading">HomeRadar Bridge</Txt>
        {paired ? (
          <>
            <View style={styles.paired}>
              <Ionicons name="checkmark-circle" size={18} color={colors.ok} />
              <Txt variant="label" testID="paired-name">
                Paired with {paired.bridgeName}
              </Txt>
            </View>
            <Txt variant="caption" selectable>
              {paired.hosts.join(" or ")} · port {paired.port}
            </Txt>
            <Txt variant="caption" testID="remote-access">
              {paired.relay
                ? `Away from home: through the relay ${relayHost(paired.relay)}`
                : "Away from home: off (turn on Remote access on the bridge's setup page, then connect once at home)"}
            </Txt>
            {session.direct ? (
              <Button label="Set up boxes, people and phones" kind="secondary" icon="construct-outline" onPress={() => router.push("/manage")} testID="open-setup" />
            ) : null}
            <View style={styles.planRow}>
              <Txt variant="caption" style={styles.planText} testID="plan-line">
                {planLine(session.subscription) ?? "Plans: longer activity history and the map away from home"}
              </Txt>
              <Button label="Plans" kind="secondary" icon="star-outline" compact onPress={() => router.push("/plans")} testID="open-plans" />
            </View>
            <View style={styles.buttonRow}>
              <Button
                label="Pair again"
                kind="secondary"
                icon="link-outline"
                compact
                onPress={() => router.push("/pair")}
              />
              <Button
                label={confirmForget ? "Tap again to forget" : "Forget bridge"}
                kind="danger"
                icon="trash-outline"
                compact
                onPress={forget}
                accessibilityHint="Removes the pairing from this phone. Also remove the phone on the bridge's setup page."
              />
            </View>
          </>
        ) : (
          <>
            <Txt muted>
              The HomeRadar Bridge sends live positions to this phone over your home network. Scan its setup code if it
              came with one. Otherwise start it, tap Pair, and approve this phone on the bridge's setup page or on a phone
              that's already set up.
            </Txt>
            <Button
              label="Pair with bridge"
              kind="secondary"
              icon="link-outline"
              onPress={() => router.push("/pair")}
              disabled={!session.pairingLoaded}
              testID="pair-bridge"
            />
          </>
        )}
      </Card>

      <Txt variant="caption" style={styles.footer}>
        No accounts, no analytics. Your floor plans and positions stay on your network; away from home they go through
        the relay end-to-end encrypted, so it can't read them.
      </Txt>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { gap: 8, paddingTop: 24, paddingBottom: 8 },
  logo: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: colors.card,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  tagline: { fontSize: 16, lineHeight: 23 },
  footer: { textAlign: "center", paddingHorizontal: 16 },
  paired: { flexDirection: "row", alignItems: "center", gap: 8 },
  buttonRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  planRow: { flexDirection: "row", alignItems: "center", gap: 12, justifyContent: "space-between" },
  planText: { flex: 1 },
});
