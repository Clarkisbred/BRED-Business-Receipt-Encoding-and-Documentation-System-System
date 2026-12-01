import { useColorScheme } from 'react-native';

const lightColors = {
  background: '#F4F6F8',
  surface: '#FFFFFF',
  surfaceMuted: '#F8FAFC',
  text: '#202124',
  muted: '#5F6672',
  line: '#E1E4E9',
  accent: '#1F5FBF',
  accentDark: '#164687',
  accentSoft: '#E8F0FC',
  danger: '#B42318',
  dangerSoft: '#FFF1F0',
  success: '#218838',
  tab: '#FFFFFF',
};

const darkColors = {
  background: '#11151B',
  surface: '#1C222B',
  surfaceMuted: '#242B35',
  text: '#F2F4F7',
  muted: '#A8B1BE',
  line: '#343D49',
  accent: '#7EADFA',
  accentDark: '#B5D0FF',
  accentSoft: '#263A56',
  danger: '#FF8B82',
  dangerSoft: '#4C2929',
  success: '#7BD39A',
  tab: '#1C222B',
};

export function useAppTheme() {
  return useColorScheme() === 'dark' ? darkColors : lightColors;
}

export type AppColors = ReturnType<typeof useAppTheme>;
