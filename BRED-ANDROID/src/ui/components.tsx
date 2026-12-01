import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppTheme } from './theme';

export function Screen({
  children,
  scroll = false,
}: {
  children: ReactNode;
  scroll?: boolean;
}) {
  const colors = useAppTheme();
  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="automatic"
        >
          {children}
        </ScrollView>
      ) : children}
    </SafeAreaView>
  );
}

export function PageHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  const colors = useAppTheme();
  return (
    <View style={styles.pageHeading}>
      <Text style={[styles.pageTitle, { color: colors.text }]}>{title}</Text>
      {subtitle ? <Text style={[styles.subtitle, { color: colors.muted }]}>{subtitle}</Text> : null}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: object }) {
  const colors = useAppTheme();
  return <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }, style]}>{children}</View>;
}

export function Field({
  label,
  labelIcon,
  ...inputProps
}: TextInputProps & { label: string; labelIcon?: ReactNode }) {
  const colors = useAppTheme();
  return (
    <View style={styles.field}>
      <View style={styles.fieldLabelRow}>
        {labelIcon ? <View accessibilityElementsHidden importantForAccessibility="no">{labelIcon}</View> : null}
        <Text style={[styles.fieldLabel, { color: colors.text }]}>{label}</Text>
      </View>
      <TextInput
        {...inputProps}
        accessibilityLabel={label}
        style={[
          styles.input,
          { backgroundColor: colors.surface, borderColor: colors.line, color: colors.text },
          inputProps.multiline && styles.multiline,
          inputProps.style,
        ]}
        placeholderTextColor={colors.muted}
        selectionColor={colors.accent}
      />
    </View>
  );
}

export function ChoiceField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { label: string; value: string }[];
  onChange: (value: string) => void;
}) {
  const colors = useAppTheme();
  return (
    <View style={styles.field}>
      <Text style={[styles.fieldLabel, { color: colors.text }]}>{label}</Text>
      <View style={styles.choiceList}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => onChange(option.value)}
              style={[
                styles.choice,
                { borderColor: selected ? colors.accent : colors.line },
                selected && { backgroundColor: colors.accentSoft },
              ]}
            >
              <Text style={{ color: selected ? colors.accent : colors.text, fontSize: 14, fontWeight: '600' }}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function ActionButton({
  title,
  onPress,
  secondary = false,
  disabled = false,
  loading = false,
}: {
  title: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  loading?: boolean;
}) {
  const colors = useAppTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: secondary ? colors.surface : colors.accent },
        secondary && { borderColor: colors.line, borderWidth: 1 },
        (disabled || loading) && styles.buttonDisabled,
        pressed && !disabled && !loading && styles.buttonPressed,
      ]}
    >
      {loading ? <ActivityIndicator color={secondary ? colors.accent : '#FFFFFF'} /> : (
        <Text style={[styles.buttonText, { color: secondary ? colors.accent : '#FFFFFF' }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Notice({
  message,
  error = false,
}: {
  message: string;
  error?: boolean;
}) {
  const colors = useAppTheme();
  return (
    <Text
      accessibilityRole={error ? 'alert' : 'text'}
      style={[
        styles.notice,
        { color: error ? colors.danger : colors.muted },
        error && { backgroundColor: colors.dangerSoft },
      ]}
    >
      {message}
    </Text>
  );
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  const colors = useAppTheme();
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.accent} />
      <Text style={[styles.subtitle, { color: colors.muted }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  scrollContent: { flexGrow: 1, padding: 20, gap: 16 },
  pageHeading: { gap: 5, marginBottom: 8 },
  pageTitle: { fontSize: 30, fontWeight: '700' },
  subtitle: { fontSize: 15, lineHeight: 21 },
  card: { borderWidth: 1, borderRadius: 16, padding: 16, gap: 9 },
  field: { gap: 7 },
  fieldLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fieldLabel: { fontSize: 14, fontWeight: '600' },
  choiceList: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, paddingHorizontal: 13, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 16,
  },
  multiline: { minHeight: 88, textAlignVertical: 'top' },
  button: {
    minHeight: 48,
    borderRadius: 11,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonDisabled: { opacity: 0.55 },
  buttonPressed: { opacity: 0.82 },
  buttonText: { fontSize: 16, fontWeight: '600' },
  notice: { borderRadius: 10, padding: 12, fontSize: 14, lineHeight: 20 },
  loading: { flex: 1, minHeight: 150, alignItems: 'center', justifyContent: 'center', gap: 12 },
});
