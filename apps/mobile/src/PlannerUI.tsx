import {
  useRef,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from "react";
import {
  AccessibilityInfo,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { iconPaths, palette, type IconName } from "@almostflow/design-tokens";
import Svg, { Path } from "react-native-svg";
import { androidFontFamily } from "./typography";

export function Glyph({ name, size = 19 }: { name: IconName; size?: number }) {
  return (
    <Svg
      importantForAccessibility="no"
      width={size}
      height={size}
      viewBox="0 0 24 24"
    >
      <Path
        d={iconPaths[name]}
        fill="none"
        stroke={name === "brand" ? palette.accentText : palette.text}
        strokeWidth={name === "brand" ? 2.8 : 1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function MobileBrand() {
  return (
    <View style={s.brand}>
      <Glyph name="brand" size={28} />
      <Text style={s.wordmark}>almostflow.</Text>
    </View>
  );
}

export function PlannerButton({
  label,
  accessibilityLabel = label,
  onPress,
  primary,
  selected,
  icon,
  disabled,
}: {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  primary?: boolean;
  selected?: boolean;
  icon?: IconName;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        primary && s.primary,
        selected && s.selected,
        (pressed || disabled) && s.pressed,
      ]}
    >
      {icon && <Glyph name={icon} size={16} />}
      <Text style={s.text}>{label}</Text>
    </Pressable>
  );
}

export function PlannerCard({
  title,
  children,
  onExpand,
  expandRef,
}: {
  title: string;
  children: ReactNode;
  onExpand?: () => void;
  expandRef?: RefObject<ComponentRef<typeof View> | null>;
}) {
  return (
    <View style={s.card}>
      <View style={s.between}>
        <Text style={s.heading} accessibilityRole="header">
          {title}
        </Text>
        {onExpand && (
          <Pressable
            ref={expandRef}
            accessibilityRole="button"
            accessibilityLabel={"Expand " + title}
            style={s.icon}
            onPress={onExpand}
          >
            <Glyph name="expand" />
          </Pressable>
        )}
      </View>
      {children}
    </View>
  );
}

export function PlannerModal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const heading = useRef<ComponentRef<typeof Text>>(null);
  return (
    <Modal
      visible
      animationType="none"
      onRequestClose={onClose}
      onShow={() => {
        if (heading.current)
          AccessibilityInfo.sendAccessibilityEvent(heading.current, "focus");
      }}
      presentationStyle="fullScreen"
    >
      <View style={s.screen} accessibilityViewIsModal>
        <View style={s.modalHeading}>
          <Text
            ref={heading}
            accessible
            accessibilityRole="header"
            style={s.heading}
          >
            {title}
          </Text>
          <PlannerButton label="Collapse" onPress={onClose} icon="close" />
        </View>
        <ScrollView
          style={s.fill}
          contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled"
        >
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

export const s = StyleSheet.create({
  brand: { flexDirection: "row", alignItems: "center", gap: 9 },
  wordmark: {
    color: palette.text,
    fontFamily: androidFontFamily,
    fontSize: 25,
    fontWeight: "800",
    letterSpacing: -1.4,
  },
  screen: { flex: 1, backgroundColor: palette.background },
  fill: { flex: 1 },
  content: { padding: 13, gap: 12 },
  modalHeading: {
    padding: 12,
    borderBottomWidth: 1,
    borderColor: palette.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  card: {
    padding: 12,
    gap: 8,
    backgroundColor: palette.panel,
    borderColor: palette.border,
    borderWidth: 1,
    borderRadius: 14,
  },
  between: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  wrap: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 6,
  },
  heading: {
    color: palette.text,
    fontFamily: androidFontFamily,
    fontSize: 20,
    fontWeight: "700",
    flexShrink: 1,
  },
  title: {
    color: palette.text,
    fontFamily: androidFontFamily,
    fontSize: 15,
    fontWeight: "600",
  },
  text: {
    color: palette.text,
    fontFamily: androidFontFamily,
    fontSize: 14,
    flexShrink: 1,
  },
  muted: {
    color: palette.muted,
    fontFamily: androidFontFamily,
    fontSize: 12,
    flexShrink: 1,
    fontVariant: ["tabular-nums"],
  },
  error: {
    color: "#ffb8a8",
    borderColor: "#754437",
    borderWidth: 1,
    borderRadius: 8,
    padding: 8,
  },
  button: {
    minHeight: 44,
    paddingVertical: 6,
    paddingHorizontal: 9,
    borderRadius: 8,
    borderColor: palette.border,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
    flexDirection: "row",
    gap: 5,
  },
  icon: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  selected: { backgroundColor: "#3a221b", borderColor: "#fb8e77" },
  primary: { backgroundColor: palette.accent, borderColor: palette.accent },
  pressed: { opacity: 0.65 },
  field: {
    minHeight: 46,
    minWidth: 0,
    color: palette.text,
    paddingHorizontal: 9,
    fontFamily: androidFontFamily,
    fontSize: 16,
    borderWidth: 1,
    borderRadius: 8,
    borderColor: palette.controlBorder,
    backgroundColor: palette.background,
  },
  row: {
    minHeight: 44,
    gap: 7,
    paddingHorizontal: 5,
    flexDirection: "row",
    alignItems: "center",
    borderTopWidth: 1,
    borderColor: palette.border,
  },
  day: {
    flex: 1,
    minHeight: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 6,
    borderWidth: 1,
    borderColor: "transparent",
  },
  dots: { height: 5, flexDirection: "row", gap: 3 },
  dot: { width: 4, height: 4, borderRadius: 2, backgroundColor: "#fb8e77" },
  amber: { backgroundColor: "#eeb76b" },
  meeting: { backgroundColor: "#40251f" },
  appointment: { backgroundColor: "#40301c" },
  check: {
    width: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  box: {
    width: 17,
    height: 17,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: palette.muted,
    justifyContent: "center",
    alignItems: "center",
  },
  checked: { backgroundColor: palette.accent, borderColor: palette.accent },
  strike: { textDecorationLine: "line-through", color: palette.muted },
  dock: {
    flexDirection: "row",
    padding: 5,
    backgroundColor: palette.panel,
    borderTopWidth: 1,
    borderColor: palette.border,
  },
  dockTab: {
    minHeight: 49,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    borderRadius: 9,
  },
  dockCapture: {
    minWidth: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: palette.accent,
    borderRadius: 22,
    margin: 5,
  },
});
