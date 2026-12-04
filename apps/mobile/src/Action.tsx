import { androidFontFamily } from "./typography";
import { palette } from "@almostflow/design-tokens";
import { Pressable, StyleSheet, Text } from "react-native";

export function Action({
  label,
  accessibilityLabel,
  disabled,
  secondary,
  onPress,
}: {
  label: string;
  accessibilityLabel?: string;
  disabled: boolean;
  secondary?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        secondary && styles.secondary,
        (disabled || pressed) && styles.faded,
      ]}
    >
      <Text style={[styles.actionLabel, secondary && styles.secondaryLabel]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  action: {
    minHeight: 48,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 6,
    padding: 10,
    borderRadius: 8,
    backgroundColor: palette.accent,
  },
  secondary: {
    backgroundColor: "transparent",
    borderWidth: 1,
    borderColor: palette.controlBorder,
  },
  faded: { opacity: 0.6 },
  actionLabel: {
    fontFamily: androidFontFamily,
    color: "#fff",
    fontSize: 16,
    fontWeight: "600",
  },
  secondaryLabel: { fontFamily: androidFontFamily, color: palette.text },
});
