import { Bangers_400Regular } from '@expo-google-fonts/bangers';
import { Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold, Figtree_800ExtraBold } from '@expo-google-fonts/figtree';
import { refresh } from '@cleo/shared';
import { useFonts } from 'expo-font';
import * as Network from 'expo-network';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { mutate } from 'swr';
import { Toaster } from '@/components/screen';
import { sendWaiting } from '@/lib/data';
import { setCalm } from '@/lib/spring';
import { store, wake } from '@/lib/store';

SplashScreen.preventAutoHideAsync();

export default function Layout() {
  const [fonts] = useFonts({ Bangers_400Regular, Figtree_500Medium, Figtree_600SemiBold, Figtree_700Bold, Figtree_800ExtraBold });
  const [awake, setAwake] = useState(false);
  useEffect(() => {
    (async () => {
      const reads = await wake().catch(() => []);
      await Promise.all(reads.map(([path, data]) => mutate(path, data, { revalidate: false })));
      setCalm(store.get('cleo.calm') === '1' || (await AccessibilityInfo.isReduceMotionEnabled().catch(() => false)));
      setAwake(true);
    })();
    // Coming back to the app, or back into signal: send what was waiting and catch up.
    const catchUp = () => { sendWaiting(); refresh(); };
    const front = AppState.addEventListener('change', (s) => { if (s === 'active') catchUp(); });
    const signal = Network.addNetworkStateListener((s) => { if (s.isConnected) catchUp(); });
    return () => { front.remove(); signal.remove(); };
  }, []);
  const ready = fonts && awake;
  useEffect(() => { if (ready) SplashScreen.hideAsync(); }, [ready]);
  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#FFF4DA' }}>
      <SafeAreaProvider>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false, animation: 'fade', contentStyle: { backgroundColor: '#FFF4DA' } }} />
        <Toaster />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
