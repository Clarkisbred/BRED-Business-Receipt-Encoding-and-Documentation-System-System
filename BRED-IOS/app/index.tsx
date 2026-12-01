import { Redirect } from 'expo-router';
import { LoadingState, Screen } from '../src/ui/components';
import { useAuth } from '../src/auth/AuthProvider';

export default function IndexRoute() {
  const { status, profile } = useAuth();
  if (status === 'loading') {
    return (
      <Screen>
        <LoadingState label="Connecting to BRED…" />
      </Screen>
    );
  }
  return <Redirect href={profile ? '/(tabs)' : '/sign-in'} />;
}
