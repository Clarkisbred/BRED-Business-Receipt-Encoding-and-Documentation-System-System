import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../src/lib/supabase';
import { ActionButton, Card, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

interface ProjectSummary {
  id: string;
  name: string;
  code: string;
  fund_source: string;
}

export default function ProjectsScreen() {
  const colors = useAppTheme();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  const load = useCallback(async () => {
    if (!supabase) return;

    const { data, error: requestError } = await supabase
      .from('projects')
      .select('id,name,code,fund_source')
      .order('name', { ascending: true })
      .limit(200);
    if (requestError) setError(requestError.message);
    else setProjects(data ?? []);
    setLoading(false);
  }, []);

  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const visible = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return search ? projects.filter((project) =>
      project.name.toLocaleLowerCase().includes(search)
      || project.code.toLocaleLowerCase().includes(search)) : projects;
  }, [query, projects]);

  return (
    <Screen>
      <View style={styles.content}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>More</Text>
        </Pressable>
        <PageHeading title="Projects" subtitle={`${projects.length} in your company`} />
        <View style={[styles.searchWrap, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Ionicons name="search-outline" size={18} color={colors.muted} />
          <TextInput
            accessibilityLabel="Search projects"
            value={query}
            onChangeText={setQuery}
            placeholder="Project name or code"
            placeholderTextColor={colors.muted}
            style={[styles.search, { color: colors.text }]}
          />
        </View>
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Try again" onPress={() => {
              setLoading(true);
              void load();
            }} secondary />
          </>
        ) : null}
        {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View> : (
          <ScrollView contentContainerStyle={styles.list}>
            {visible.length ? visible.map((project) => (
              <Card key={project.id}>
                <Text style={[styles.name, { color: colors.text }]}>{project.name}</Text>
                <Text style={[styles.meta, { color: colors.muted }]}>Code {project.code}</Text>
                {project.fund_source ? <Text style={[styles.meta, { color: colors.muted }]}>{project.fund_source}</Text> : null}
              </Card>
            )) : (
              <Card>
                <Text style={[styles.name, { color: colors.text }]}>
                  {query.trim() ? 'No projects match' : 'No projects yet'}
                </Text>
                <Text style={[styles.meta, { color: colors.muted }]}>
                  {query.trim() ? 'Try another project name or code.' : 'Projects added on the PC will appear here.'}
                </Text>
              </Card>
            )}
          </ScrollView>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, padding: 20, gap: 12 },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  searchWrap: { minHeight: 48, borderWidth: 1, borderRadius: 11, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 },
  search: { flex: 1, minHeight: 46, fontSize: 16 },
  list: { gap: 10, paddingBottom: 20 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 16, fontWeight: '600' },
  meta: { fontSize: 14, lineHeight: 20 },
});
