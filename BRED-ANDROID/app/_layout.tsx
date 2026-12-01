import 'react-native-url-polyfill/auto';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider } from '../src/auth/AuthProvider';
import { ThemePreferenceProvider } from '../src/ui/ThemePreferenceProvider';
import { useAppTheme } from '../src/ui/theme';

function AppNavigator() {
  const colors = useAppTheme();
  return (
    <>
      <StatusBar style="auto" />
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          freezeOnBlur: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      />
    </>
  );
}

export default function RootLayout() {
  return (
    <ThemePreferenceProvider>
      <AuthProvider>
        <AppNavigator />
      </AuthProvider>
    </ThemePreferenceProvider>
  );
}
