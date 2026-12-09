/**
 * Identity requirement photos for school ID and COR.
 * Used by sign-up (RegisterScreen) and by resubmission after a rejection (VerifyIdentityScreen).
 */
import { Alert, Image, StyleSheet, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { colors, radius } from '../theme';
import { Icon } from './Icon';
import { Button, Card, Row, T } from './ui';

export type Photo = { uri: string; base64: string };

const PICKER_OPTIONS: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.5, base64: true };

/** Opens the camera or the photo library. Returns null if cancelled. */
async function pickPhoto(fromLibrary: boolean): Promise<Photo | null> {
  const permission = fromLibrary
    ? await ImagePicker.requestMediaLibraryPermissionsAsync()
    : await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) {
    Alert.alert('Permission needed', fromLibrary ? 'Allow photo access to choose a picture.' : 'Allow camera access to take the photo.');
    return null;
  }
  const result = fromLibrary
    ? await ImagePicker.launchImageLibraryAsync(PICKER_OPTIONS)
    : await ImagePicker.launchCameraAsync({
        ...PICKER_OPTIONS,
        cameraType: ImagePicker.CameraType.back,
      });
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return null;
  if (asset.base64) return { uri: asset.uri, base64: asset.base64 };
  if (asset.uri?.startsWith('data:')) {
    const idx = asset.uri.indexOf('base64,');
    if (idx !== -1) return { uri: asset.uri, base64: asset.uri.slice(idx + 7) };
  }
  return null;
}

export function PhotoCard({
  title,
  hint,
  icon,
  photo,
  cameraOnly = false,
  verified,
  uploadLabel,
  onChange,
}: {
  title: string;
  hint: string;
  icon: string;
  photo?: Photo | null;
  cameraOnly?: boolean;
  verified?: boolean;
  uploadLabel?: string;
  onChange: (photo: Photo) => void;
}) {
  const complete = Boolean(photo) && (verified ?? true);
  const take = async (fromLibrary: boolean) => {
    const p = await pickPhoto(fromLibrary);
    if (p) onChange(p);
  };
  return (
    <Card style={{ gap: 10 }}>
      <Row gap={8}>
        <Icon name={complete ? 'check_circle' : icon} size={22} color={complete ? colors.success : colors.primary} />
        <View style={{ flex: 1 }}>
          <T variant="h3">{title}</T>
          <T variant="tiny">{hint}</T>
        </View>
      </Row>
      {uploadLabel && !cameraOnly ? (
        <View style={{ gap: 8 }}>
          <Button icon="photo_camera" label={photo ? 'Retake photo' : 'Take photo'} onPress={() => take(false)} />
          <Button icon="image" label={uploadLabel} variant="outline" onPress={() => take(true)} />
        </View>
      ) : (
        <Row gap={8}>
          <Button
            small
            style={{ flex: 1 }}
            icon="photo_camera"
            label={photo ? 'Retake' : 'Take photo'}
            variant={photo ? 'outline' : 'primary'}
            onPress={() => take(false)}
          />
          {!cameraOnly && <Button small style={{ flex: 1 }} icon="image" label="Choose" variant="outline" onPress={() => take(true)} />}
        </Row>
      )}
      {photo && <Image source={{ uri: photo.uri }} style={styles.preview} resizeMode="contain" />}
    </Card>
  );
}

const styles = StyleSheet.create({
  preview: { width: '100%', height: 180, borderRadius: radius.md, backgroundColor: colors.surfaceContainer },
});
