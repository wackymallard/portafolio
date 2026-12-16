import Ionicons from "@expo/vector-icons/Ionicons";
import { Redirect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import type { ComponentProps } from "react";
import type { ColorValue } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSession } from "@/session/SessionProvider";
import { colors, fontFamily } from "@/theme";

type IconName = ComponentProps<typeof Ionicons>["name"];

const icon =
  (name: IconName) =>
  ({ color, size }: { color: ColorValue; size: number }) => <Ionicons name={name} color={color as string} size={size} />;

export default function TabsLayout() {
  const { mode } = useSession();
  const insets = useSafeAreaInsets();
  // Deep links or a reload can land here without a session: start over.
  if (!mode) return <Redirect href="/" />;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.wall,
          // Icon (28) + label (14) + item padding (10) must fit inside.
          height: 64 + insets.bottom,
          paddingTop: 4,
          paddingBottom: Math.max(insets.bottom, 6),
        },
        tabBarLabelStyle: { fontFamily: fontFamily.bodyMedium, fontSize: 11, lineHeight: 14 },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="map" options={{ title: "Map", tabBarIcon: icon("map-outline") }} />
      <Tabs.Screen name="people" options={{ title: "People", tabBarIcon: icon("people-outline") }} />
      <Tabs.Screen name="activity" options={{ title: "Activity", tabBarIcon: icon("pulse-outline") }} />
      <Tabs.Screen name="sensors" options={{ title: "Sensors", tabBarIcon: icon("radio-outline") }} />
    </Tabs>
  );
}
