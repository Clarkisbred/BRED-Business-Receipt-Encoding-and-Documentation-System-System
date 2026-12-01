import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import MapView, { Marker } from 'react-native-maps';
import { useAuth } from '../src/auth/AuthProvider';
import { supabase } from '../src/lib/supabase';
import type { ProjectMapMarkerRow } from '../src/types/database';
import { ActionButton, Card, ChoiceField, Notice, PageHeading, Screen } from '../src/ui/components';
import { useAppTheme } from '../src/ui/theme';

type MarkerStatus = 'All' | ProjectMapMarkerRow['status'];
type MapMarker = ProjectMapMarkerRow & { project_name: string };

const statusOptions: { label: string; value: MarkerStatus }[] = [
  { label: 'All', value: 'All' },
  { label: 'Active', value: 'Active' },
  { label: 'Delayed', value: 'Delayed' },
  { label: 'At risk', value: 'At Risk' },
  { label: 'Stopped', value: 'Stopped' },
  { label: 'Completed', value: 'Completed' },
];

function markerColor(status: ProjectMapMarkerRow['status']): string {
  if (status === 'At Risk' || status === 'Stopped') return '#B42318';
  if (status === 'Delayed') return '#B54708';
  if (status === 'Completed' || status === 'Archived') return '#218838';
  return '#1F5FBF';
}

export default function ProjectMapScreen() {
  const colors = useAppTheme();
  const { profile } = useAuth();
  const mapRef = useRef<MapView>(null);
  const [markers, setMarkers] = useState<MapMarker[]>([]);
  const [status, setStatus] = useState<MarkerStatus>('All');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<MapMarker | null>(null);
  const [loading, setLoading] = useState(Boolean(supabase));
  const [mapReady, setMapReady] = useState(false);
  const [error, setError] = useState<string | null>(supabase ? null : 'Supabase is not configured.');
  const canManageMarkers = profile?.role === 'admin' || profile?.role === 'creator';

  const load = useCallback(async () => {
    if (!supabase) return;
    setLoading(true);
    setError(null);
    try {
      const markerRows: ProjectMapMarkerRow[] = [];
      const pageSize = 500;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error: markerError } = await supabase
          .from('project_map_markers')
          .select('id,company_id,project_id,marker_name,latitude,longitude,marker_type,status,description,last_seen_at,created_at')
          .order('marker_name', { ascending: true })
          .order('id', { ascending: true })
          .range(offset, offset + pageSize - 1);
        if (markerError) throw markerError;
        const page = data ?? [];
        markerRows.push(...page);
        if (page.length < pageSize) break;
      }
      const { data: projectRows, error: projectError } = await supabase
        .from('projects')
        .select('id,name')
        .order('name', { ascending: true })
        .limit(1000);
      if (projectError) throw projectError;
      const projectNames = new Map((projectRows ?? []).map((project) => [project.id, project.name]));
      const loaded = markerRows.map((marker) => ({
        ...marker,
        project_name: projectNames.get(marker.project_id) ?? 'Project unavailable',
      }));
      setMarkers(loaded);
      setSelected((current) => current ? loaded.find((marker) => marker.id === current.id) ?? null : null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Project locations could not be loaded.');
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
    return markers.filter((marker) =>
      (status === 'All' || marker.status === status)
      && (!search
        || marker.marker_name.toLocaleLowerCase().includes(search)
        || marker.project_name.toLocaleLowerCase().includes(search)
        || marker.marker_type.toLocaleLowerCase().includes(search)));
  }, [markers, query, status]);
  const selectedMarker = selected ? visible.find((marker) => marker.id === selected.id) ?? null : null;

  const fitVisibleMarkers = useCallback(() => {
    if (!mapReady || visible.length === 0) return;
    mapRef.current?.fitToCoordinates(
      visible.map((marker) => ({ latitude: marker.latitude, longitude: marker.longitude })),
      { edgePadding: { top: 44, right: 44, bottom: 44, left: 44 }, animated: true },
    );
  }, [mapReady, visible]);

  useEffect(() => {
    fitVisibleMarkers();
  }, [fitVisibleMarkers]);

  async function openInMaps(marker: MapMarker) {
    const url = `https://www.google.com/maps/search/?api=1&query=${marker.latitude},${marker.longitude}`;
    try {
      await Linking.openURL(url);
    } catch (reason) {
      Alert.alert('Could not open maps', reason instanceof Error ? reason.message : 'Try again.');
    }
  }

  return (
    <Screen>
      <View style={styles.content}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={styles.back}>
          <Text style={[styles.backText, { color: colors.accent }]}>‹ More</Text>
        </Pressable>
        <View style={styles.headingRow}>
          <PageHeading title="Live project map" subtitle={`${visible.length} verified location${visible.length === 1 ? '' : 's'}`} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh project locations"
            onPress={() => { void load(); }}
            disabled={loading}
            style={styles.iconButton}
          >
            <Ionicons name="refresh-outline" size={22} color={colors.accent} />
          </Pressable>
        </View>
        <View style={[styles.searchWrap, { backgroundColor: colors.surface, borderColor: colors.line }]}>
          <Ionicons name="search-outline" size={18} color={colors.muted} />
          <TextInput
            accessibilityLabel="Search project locations"
            value={query}
            onChangeText={setQuery}
            placeholder="Search project, marker, or type"
            placeholderTextColor={colors.muted}
            style={[styles.search, { color: colors.text }]}
            returnKeyType="search"
          />
        </View>
        <ChoiceField label="Filter by status" value={status} options={statusOptions} onChange={(value) => {
          const option = statusOptions.find((candidate) => candidate.value === value);
          if (option) setStatus(option.value);
        }} />
        {canManageMarkers ? <ActionButton title="Add project location" onPress={() => router.push('/map-marker-edit')} secondary /> : null}
        {error ? (
          <>
            <Notice message={error} error />
            <ActionButton title="Reload locations" onPress={() => { void load(); }} secondary />
          </>
        ) : null}
        {loading ? (
          <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View>
        ) : (
          <>
            <View style={[styles.mapFrame, { borderColor: colors.line }]}>
              <MapView
                ref={mapRef}
                style={StyleSheet.absoluteFill}
                initialRegion={{
                  latitude: 12.8797,
                  longitude: 121.774,
                  latitudeDelta: 12,
                  longitudeDelta: 12,
                }}
                onMapReady={() => setMapReady(true)}
                onMapLoaded={fitVisibleMarkers}
                onPress={() => setSelected(null)}
                showsCompass
                toolbarEnabled
              >
                {visible.map((marker) => (
                  <Marker
                    key={marker.id}
                    coordinate={{ latitude: marker.latitude, longitude: marker.longitude }}
                    title={marker.marker_name}
                    description={`${marker.project_name} · ${marker.status}`}
                    pinColor={markerColor(marker.status)}
                    onPress={() => setSelected(marker)}
                    tracksViewChanges={false}
                  />
                ))}
              </MapView>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Show all filtered locations on map"
                onPress={fitVisibleMarkers}
                style={[styles.fitButton, { backgroundColor: colors.surface }]}
              >
                <Ionicons name="scan-outline" size={20} color={colors.accent} />
              </Pressable>
            </View>
            <Text style={[styles.mapAttribution, { color: colors.muted }]}>Map tiles provided by Google Maps.</Text>
            {selectedMarker ? (
              <Card>
                <View style={styles.selectedTop}>
                  <View style={styles.selectedCopy}>
                    <Text style={[styles.markerTitle, { color: colors.text }]}>{selectedMarker.marker_name}</Text>
                    <Text style={[styles.meta, { color: colors.muted }]}>{selectedMarker.project_name} · {selectedMarker.marker_type} · {selectedMarker.status}</Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Close selected location"
                    onPress={() => setSelected(null)}
                    style={styles.closeButton}
                  >
                    <Ionicons name="close" size={20} color={colors.muted} />
                  </Pressable>
                </View>
                {selectedMarker.description ? <Text style={[styles.meta, { color: colors.muted }]}>{selectedMarker.description}</Text> : null}
                <Text style={[styles.coordinate, { color: colors.muted }]}>{selectedMarker.latitude}, {selectedMarker.longitude}</Text>
                <ActionButton title="Open in maps" onPress={() => { void openInMaps(selectedMarker); }} secondary />
              </Card>
            ) : visible.length === 0 ? (
              <Card>
                <Text style={[styles.markerTitle, { color: colors.text }]}>{markers.length ? 'No matching locations' : 'No verified locations yet'}</Text>
                <Text style={[styles.meta, { color: colors.muted }]}>
                  {markers.length ? 'Change the search or status filter.' : 'Project locations added by an administrator will appear here.'}
                </Text>
              </Card>
            ) : (
              <ScrollView horizontal contentContainerStyle={styles.markerList} showsHorizontalScrollIndicator={false}>
                {visible.map((marker) => (
                  <Pressable
                    key={marker.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Show ${marker.marker_name} on map`}
                    onPress={() => {
                      setSelected(marker);
                      mapRef.current?.animateToRegion({
                        latitude: marker.latitude,
                        longitude: marker.longitude,
                        latitudeDelta: 0.035,
                        longitudeDelta: 0.035,
                      }, 350);
                    }}
                  >
                    <Card style={styles.markerCard}>
                      <Text numberOfLines={1} style={[styles.markerTitle, { color: colors.text }]}>{marker.marker_name}</Text>
                      <Text numberOfLines={1} style={[styles.meta, { color: colors.muted }]}>{marker.project_name}</Text>
                      <Text style={[styles.statusText, { color: markerColor(marker.status) }]}>{marker.status}</Text>
                    </Card>
                  </Pressable>
                ))}
              </ScrollView>
            )}
          </>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, padding: 20, gap: 12 },
  back: { minHeight: 36, justifyContent: 'center', alignSelf: 'flex-start', marginLeft: -8 },
  backText: { fontSize: 16 },
  headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  searchWrap: { minHeight: 48, borderWidth: 1, borderRadius: 11, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 },
  search: { flex: 1, minHeight: 46, fontSize: 16 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  mapFrame: { flex: 1, minHeight: 300, borderWidth: 1, borderRadius: 14, overflow: 'hidden' },
  fitButton: { position: 'absolute', right: 12, bottom: 12, width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', elevation: 2 },
  mapAttribution: { fontSize: 12, textAlign: 'right', marginTop: -7 },
  selectedTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  selectedCopy: { flex: 1, gap: 4 },
  closeButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: -10, marginRight: -8 },
  markerTitle: { fontSize: 16, fontWeight: '700' },
  meta: { fontSize: 13, lineHeight: 19 },
  coordinate: { fontSize: 12, fontVariant: ['tabular-nums'] },
  markerList: { gap: 10, paddingBottom: 4 },
  markerCard: { width: 210, minHeight: 104, justifyContent: 'center' },
  statusText: { fontSize: 13, fontWeight: '700' },
});
