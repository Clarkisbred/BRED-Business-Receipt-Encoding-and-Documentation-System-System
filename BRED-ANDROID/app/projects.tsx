import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../src/lib/supabase';
import type { ProjectRow } from '../src/types/database';
import { ActionButton, Card, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

export default function ProjectsScreen() {
  const colors = useAppTheme();
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(Boolean(supabase));
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    try {
      const { data, error: requestError } = await supabase
        .from('projects')
        .select('id,name,code,fund_source,company_id,status,client_name,contract_amount,revised_contract_amount,start_date,original_completion_date,revised_completion_date,latitude,longitude,description')
        .order('name', { ascending: true })
        .limit(200);
      if (requestError) throw requestError;
      setProjects(data ?? []);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Projects could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => {
    let active = true;
    void Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]));

  const visible = useMemo(() => {
    const search = query.trim().toLocaleLowerCase();
    return search ? projects.filter((project) =>
      project.name.toLocaleLowerCase().includes(search)
      || project.code.toLocaleLowerCase().includes(search)) : projects;
  }, [query, projects]);

  return (
    <Screen>
      <View style={styles.content}>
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
            returnKeyType="search"
          />
        </View>
        <ActionButton title="Add project" onPress={() => router.push('/project-edit')} />
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Try again" onPress={() => { void load(); }} secondary />
          </>
        ) : null}
        {loading ? <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View> : (
          <ScrollView contentContainerStyle={styles.list}>
            {visible.length ? visible.map((project) => (
              <Pressable
                key={project.id}
                accessibilityRole="button"
                accessibilityLabel={`Edit project ${project.name}`}
                onPress={() => router.push({ pathname: '/project-edit', params: { id: project.id } })}
              >
                <Card>
                  <View style={styles.row}>
                    <Text style={[styles.name, { color: colors.text }]}>{project.name}</Text>
                    <Ionicons name="chevron-forward" size={18} color={colors.muted} />
                  </View>
                  <Text style={[styles.meta, { color: colors.muted }]}>Code {project.code} · {project.status}</Text>
                  {project.client_name ? <Text style={[styles.meta, { color: colors.muted }]}>{project.client_name}</Text> : null}
                  {project.fund_source ? <Text style={[styles.meta, { color: colors.muted }]}>{project.fund_source}</Text> : null}
                  <Text style={[styles.meta, { color: colors.muted }]}>
                    Contract ₱{Number(project.revised_contract_amount || project.contract_amount || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </Text>
                </Card>
              </Pressable>
            )) : (
              <Card>
                <Text style={[styles.name, { color: colors.text }]}>
                  {query.trim() ? 'No projects match' : 'No projects yet'}
                </Text>
                <Text style={[styles.meta, { color: colors.muted }]}>
                  {query.trim() ? 'Try another project name or code.' : 'Add a project to use it on receipts and project records.'}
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
  searchWrap: { minHeight: 48, borderWidth: 1, borderRadius: 11, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 },
  search: { flex: 1, minHeight: 46, fontSize: 16 },
  list: { gap: 10, paddingBottom: 20 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: '600' },
  meta: { fontSize: 14, lineHeight: 20 },
});
