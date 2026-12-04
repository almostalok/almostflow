import { Platform } from "react-native";

export const androidFontFamily =
  Platform.OS === "android" ? "Inter" : undefined;
