import Ionicons from "@expo/vector-icons/Ionicons";
import { router } from "expo-router";
import { StyleSheet, View } from "react-native";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";
import { useSession } from "@/session/SessionProvider";
import { colors } from "@/theme";

export default function Welcome() {
  const session = useSession();

  const tryDemo = () => {
    session.startDemo();
    router.push("/map");
  };

  const openHouse = () => {
    if (session.hasHomePlan) {
      session.startHome();
      router.push("/map");
    } else {
      router.push("/plan");
    }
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
            ? "Your floor plans are saved on this phone. Movement is simulated until you pair the bridge."
            : "Upload a picture of your floor plan, set its scale and mark the rooms. It stays on this phone."}
        </Txt>
        <Button
          label={session.hasHomePlan ? "Open my house" : "Set up my house"}
          kind="secondary"
          icon="home-outline"
          onPress={openHouse}
          disabled={!session.planLoaded}
          testID="my-house"
        />
        {session.hasHomePlan ? (
          <Button label="Edit floor plans" kind="ghost" icon="create-outline" onPress={() => router.push("/plan")} compact />
        ) : null}
      </Card>

      <Card>
        <Txt variant="heading">Home Assistant bridge</Txt>
        <Txt muted>
          Live positions come from the HomeRadar Bridge add-on on your Home Assistant. Pairing by QR code is coming
          next.
        </Txt>
        <Button label="Pair with bridge" kind="secondary" icon="qr-code-outline" disabled accessibilityHint="Not available yet" />
      </Card>

      <Txt variant="caption" style={styles.footer}>
        No accounts, no analytics, no cloud. Your plans and positions never leave your network.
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
});
