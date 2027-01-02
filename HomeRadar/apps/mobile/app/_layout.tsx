import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from "@expo-google-fonts/inter";
import { SpaceGrotesk_600SemiBold, SpaceGrotesk_700Bold } from "@expo-google-fonts/space-grotesk";
import { useFonts } from "expo-font";
import { DarkTheme, SplashScreen, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { PlanWatcher } from "@/purchases/PlanWatcher";
import { SessionProvider } from "@/session/SessionProvider";
import { colors, fontFamily } from "@/theme";

SplashScreen.preventAutoHideAsync().catch(() => {});

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.accent,
    background: colors.background,
    card: colors.card,
    text: colors.text,
    border: colors.wall,
    notification: colors.accent,
  },
};

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    SpaceGrotesk_600SemiBold,
    SpaceGrotesk_700Bold,
  });
  const ready = fontsLoaded || Boolean(fontError);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return null;

  return (
    <SafeAreaProvider>
      <ThemeProvider value={theme}>
        <SessionProvider>
          <StatusBar style="light" />
          <PlanWatcher />
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: colors.background },
              headerTintColor: colors.text,
              headerTitleStyle: { fontFamily: fontFamily.heading },
              headerShadowVisible: false,
              contentStyle: { backgroundColor: colors.background },
            }}
          >
            <Stack.Screen name="index" options={{ headerShown: false }} />
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            <Stack.Screen name="plan/index" options={{ title: "Floor plans" }} />
            <Stack.Screen name="plan/[floorId]" options={{ title: "Edit floor plan" }} />
            <Stack.Screen name="pair" options={{ title: "Pair with bridge" }} />
            <Stack.Screen name="manage" options={{ title: "Set up" }} />
            <Stack.Screen name="box" options={{ title: "Set up" }} />
            <Stack.Screen name="setup" options={{ title: "Set up" }} />
            <Stack.Screen name="plans" options={{ title: "Plans" }} />
            <Stack.Screen name="dashboard" options={{ headerShown: false, title: "HomeRadar" }} />
          </Stack>
        </SessionProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
