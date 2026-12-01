import { Stack } from 'expo-router';
import { useAppTheme } from '../../../src/ui/theme';

export default function MessagesLayout() {
  const colors = useAppTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        animation: 'slide_from_right',
        freezeOnBlur: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
}
