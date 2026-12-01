import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../src/auth/AuthProvider';
import { ActionButton, Card, Notice, PageHeading, Screen } from '../../src/ui/components';
import { useAppTheme } from '../../src/ui/theme';

const links = [
  { title: 'Suppliers', detail: 'Find company suppliers', icon: 'business-outline' as const, href: '/suppliers' as const },
  { title: 'Projects', detail: 'Review active projects', icon: 'briefcase-outline' as const, href: '/projects' as const },
  { title: 'Live project map', detail: 'View verified project locations', icon: 'map-outline' as const, href: '/map' as const },
  { title: 'Construction risks', detail: 'Review project risk levels and mitigation', icon: 'warning-outline' as const, href: '/construction-risks' as const },
  { title: 'Billing & finance', detail: 'Review collections and receivables', icon: 'cash-outline' as const, href: '/billing' as const },
  { title: 'Cash flow', detail: 'Compare collections and approved payments', icon: 'swap-vertical-outline' as const, href: '/cash-flow' as const },
  { title: 'Royalties', detail: 'Track royalty billing and withholding returns', icon: 'trending-up-outline' as const, href: '/royalties' as const },
  { title: 'Settings', detail: 'Appearance and password', icon: 'settings-outline' as const, href: '/settings' as const },
  { title: 'Reports', detail: 'Review receipt spending', icon: 'bar-chart-outline' as const, href: '/reports' as const },
  { title: 'Users', detail: 'Manage company accounts', icon: 'people-outline' as const, href: '/users' as const, roles: ['admin', 'creator'] },
  { title: 'Companies', detail: 'Manage company records', icon: 'business-outline' as const, href: '/companies' as const, roles: ['creator'] },
  { title: 'Activity log', detail: 'Review recent company changes', icon: 'list-outline' as const, href: '/activity-log' as const, roles: ['admin', 'creator'] },
  { title: 'History', detail: 'Review cross-company messages', icon: 'time-outline' as const, href: '/history' as const, roles: ['creator'] },
];

export default function MoreScreen() {
  const { profile, signOut } = useAuth();
  const colors = useAppTheme();

  function confirmSignOut() {
    Alert.alert('Sign out of BRED?', 'You can sign back in with your PC account.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => { void signOut().catch((error: unknown) => Alert.alert('Could not sign out', error instanceof Error ? error.message : 'Try again.')); },
      },
    ]);
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content}>
        <PageHeading title="More" subtitle="Company data and account." />
        <Card>
          <Text style={[styles.name, { color: colors.text }]}>{profile?.fullName}</Text>
          <Text style={[styles.meta, { color: colors.muted }]}>{profile?.email}</Text>
          <Text style={[styles.meta, { color: colors.muted }]}>{profile?.companyName} · {profile?.role}</Text>
        </Card>
        <View style={styles.links}>
          {links.filter((item) => item.roles === undefined || item.roles.includes(profile ? profile.role : 'encoder')).map((item) => (
            <Link key={item.title} href={item.href} asChild>
              <Pressable accessibilityRole="button">
                <Card style={styles.linkCard}>
                  <View style={[styles.icon, { backgroundColor: colors.accentSoft }]}>
                    <Ionicons name={item.icon} size={21} color={colors.accent} />
                  </View>
                  <View style={styles.linkCopy}>
                    <Text style={[styles.linkTitle, { color: colors.text }]}>{item.title}</Text>
                    <Text style={[styles.meta, { color: colors.muted }]}>{item.detail}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                </Card>
              </Pressable>
            </Link>
          ))}
        </View>
        <ActionButton title="Sign out" onPress={confirmSignOut} secondary />
        <Notice message="Records sync through your company's Supabase account when you are online." />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 16 },
  name: { fontSize: 17, fontWeight: '700' },
  meta: { fontSize: 14, lineHeight: 20 },
  links: { gap: 10 },
  linkCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  linkCopy: { flex: 1, gap: 3 },
  linkTitle: { fontSize: 16, fontWeight: '600' },
});
