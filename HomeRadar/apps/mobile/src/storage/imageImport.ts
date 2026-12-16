import { MAX_IMAGE_SIDE_PX } from "@homeradar/core";
import * as DocumentPicker from "expo-document-picker";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { Image } from "react-native";
import type { PickedImage } from "./types";

export type ImageSource = "photos" | "files";

function imageSize(uri: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    Image.getSize(uri, (width, height) => resolve({ width, height }), reject);
  });
}

/**
 * Lets the user choose a floor plan image, then re-encodes it as PNG, at most
 * MAX_IMAGE_SIDE_PX on the long side. Re-encoding also strips photo metadata
 * such as GPS location. Returns null if the user cancels.
 */
export async function pickPlanImage(source: ImageSource): Promise<PickedImage | null> {
  let picked: PickedImage | null = null;
  if (source === "photos") {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: false,
      quality: 1,
      exif: false,
    });
    const asset = result.canceled ? undefined : result.assets[0];
    if (asset) picked = { uri: asset.uri, width: asset.width, height: asset.height };
  } else {
    const result = await DocumentPicker.getDocumentAsync({
      type: ["image/png", "image/jpeg", "image/heic", "image/webp"],
      copyToCacheDirectory: true,
      multiple: false,
    });
    const asset = result.canceled ? undefined : result.assets[0];
    if (asset) picked = { uri: asset.uri, ...(await imageSize(asset.uri)) };
  }
  if (!picked) return null;
  if (!picked.width || !picked.height) picked = { ...picked, ...(await imageSize(picked.uri)) };
  return normalise(picked);
}

async function normalise(image: PickedImage): Promise<PickedImage> {
  const longSide = Math.max(image.width, image.height);
  const context = ImageManipulator.manipulate(image.uri);
  if (longSide > MAX_IMAGE_SIDE_PX) {
    const k = MAX_IMAGE_SIDE_PX / longSide;
    context.resize({ width: Math.round(image.width * k), height: Math.round(image.height * k) });
  }
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ format: SaveFormat.PNG });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}
