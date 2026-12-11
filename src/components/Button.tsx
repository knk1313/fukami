import { ActivityIndicator, Pressable, type PressableProps } from "react-native";

import { useStageTheme } from "../theme/stage";
import { Text } from "./Text";

export interface ButtonProps extends Omit<PressableProps, "children" | "style"> {
  children: string;
  /** 処理中。押せなくなり、輪と pendingLabel を出す */
  pending?: boolean;
  /** 処理中に出す文字。読み上げにも使う */
  pendingLabel?: string;
}

/** 文字だけの四角いボタン。押せない間（disabled、pending）は薄くする */
export function Button({ children, disabled, pending, pendingLabel = "Working", accessibilityLabel, accessibilityState, ...props }: ButtonProps) {
  const theme = useStageTheme();
  const inactive = Boolean(disabled || pending);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (pending ? pendingLabel : undefined)}
      accessibilityState={{ ...accessibilityState, disabled: inactive, busy: Boolean(pending) }}
      // 押せない間は disabled で押す操作だけを止める。読み上げでは、押せないボタンとして残る
      disabled={inactive}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: theme.spacing.s,
        minHeight: theme.hitSize,
        paddingHorizontal: theme.spacing.m,
        paddingVertical: theme.spacing.s,
        borderRadius: theme.radius.md,
        backgroundColor: pressed && !inactive ? theme.colors.muted : theme.colors.secondary,
        opacity: inactive ? 0.5 : 1,
      })}
      {...props}
    >
      {pending ? <ActivityIndicator size="small" color={theme.colors["secondary-foreground"]} /> : null}
      <Text numberOfLines={1} style={{ color: theme.colors["secondary-foreground"], fontWeight: theme.fontWeight.medium }}>
        {pending ? pendingLabel : children}
      </Text>
    </Pressable>
  );
}
