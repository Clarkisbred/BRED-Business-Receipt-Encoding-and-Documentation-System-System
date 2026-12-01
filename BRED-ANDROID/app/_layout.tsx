import 'react-native-url-polyfill/auto';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider } from '../src/auth/AuthProvider';
import { ThemePreferenceProvider } from '../src/ui/ThemePreferenceProvider';

export default function RootLayout() {
  return (
    <ThemePreferenceProvider>
      <AuthProvider>
        <StatusBar style="auto" />
        <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }} />
      </AuthProvider>
    </ThemePreferenceProvider>
  );
}
