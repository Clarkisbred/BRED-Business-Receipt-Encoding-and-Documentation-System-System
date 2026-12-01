import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/auth/AuthProvider';
import { supabase } from '../src/lib/supabase';
import type { ProjectRow } from '../src/types/database';
import { ActionButton, ChoiceField, Field, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

const markerTypeValues = ['Site', 'Office', 'Camp', 'Storage', 'Checkpoint', 'Milestone', 'Hazard'] as const;
const markerTypes = markerTypeValues
  .map((value) => ({ label: value, value }));
const markerStatusValues = ['Active', 'Delayed', 'At Risk', 'Stopped', 'Completed', 'Archived'] as const;
const markerStatuses = markerStatusValues
  .map((value) => ({ label: value, value }));
type MarkerType = typeof markerTypeValues[number];
type MarkerStatus = typeof markerStatusValues[number];

function parseCoordinate(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export default function MapMarkerEditScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const [projects, setProjects] = useState<Pick<ProjectRow, 'id' | 'name'>[]>([]);
  const [projectId, setProjectId] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<MarkerType>('Site');
  const [status, setStatus] = useState<MarkerStatus>('Active');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(Boolean(supabase));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');
  const canManageMarkers = profile?.role === 'admin' || profile?.role === 'creator';

  useEffect(() => {
    const client = supabase;
    if (!client || !canManageMarkers) return;
    let active = true;
    async function loadProjects(activeClient: NonNullable<typeof supabase>) {
      try {
        const { data, error: requestError } = await activeClient
          .from('projects')
          .select('id,name')
          .order('name', { ascending: true })
          .limit(1000);
        if (requestError) throw requestError;
        if (!active) return;
        const loaded = data ?? [];
        setProjects(loaded);
        if (loaded.length) setProjectId(loaded[0].id);
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'Projects could not be loaded.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void loadProjects(client);
    return () => { active = false; };
  }, [canManageMarkers]);

  async function saveMarker() {
    const lat = parseCoordinate(latitude);
    const lng = parseCoordinate(longitude);
    if (!projectId) {
      setError('Choose a project for this location.');
      return;
    }
    if (!name.trim()) {
      setError('Enter a location name.');
      return;
    }
    if (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng)
      || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      setError('Enter a valid latitude (-90 to 90) and longitude (-180 to 180).');
      return;
    }
    if (!supabase) {
      setError('Supabase is not configured.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const { error: saveError } = await supabase.from('project_map_markers').insert({
        project_id: projectId,
        marker_name: name.trim(),
        latitude: lat,
        longitude: lng,
        marker_type: type,
        status,
        description: description.trim() || null,
      });
      if (saveError) throw saveError;
      router.back();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Project location could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Ionicons name="chevron-back" size={22} color={colors.accent} />
          <Text style={[styles.backText, { color: colors.accent }]}>Project map</Text>
        </Pressable>
        <PageHeading title="Add project location" subtitle="Coordinates are saved to your company's project map." />
        {error ? <Notice message={error} error /> : null}
        {!canManageMarkers ? (
          <Notice message="Only administrators and Creator accounts can add project locations." error />
        ) : loading ? (
          <Text style={[styles.help, { color: colors.muted }]}>Loading projects…</Text>
        ) : projects.length === 0 ? (
          <Notice message="Create a project before adding a map location." />
        ) : (
          <View style={styles.form}>
            <ChoiceField
              label="Project"
              value={projectId}
              options={projects.map((project) => ({ label: project.name, value: project.id }))}
              onChange={setProjectId}
            />
            <Field label="Location name" value={name} onChangeText={setName} placeholder="e.g. North site entrance" autoCapitalize="words" />
            <ChoiceField
              label="Location type"
              value={type}
              options={markerTypes}
              onChange={(value) => {
                const match = markerTypeValues.find((candidate) => candidate === value);
                if (match) setType(match);
              }}
            />
            <ChoiceField
              label="Status"
              value={status}
              options={markerStatuses}
              onChange={(value) => {
                const match = markerStatusValues.find((candidate) => candidate === value);
                if (match) setStatus(match);
              }}
            />
            <View style={styles.coordinates}>
              <View style={styles.coordinateField}>
                <Field label="Latitude" value={latitude} onChangeText={setLatitude} keyboardType="numbers-and-punctuation" placeholder="12.8797" />
              </View>
              <View style={styles.coordinateField}>
                <Field label="Longitude" value={longitude} onChangeText={setLongitude} keyboardType="numbers-and-punctuation" placeholder="121.7740" />
              </View>
            </View>
            <Field label="Description" value={description} onChangeText={setDescription} multiline autoCapitalize="sentences" placeholder="Optional details about this location" />
            <ActionButton title="Save project location" onPress={() => { void saveMarker(); }} loading={saving} />
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 16, paddingBottom: 32 },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  form: { gap: 16 },
  coordinates: { flexDirection: 'row', gap: 10 },
  coordinateField: { flex: 1 },
  help: { fontSize: 14 },
});
