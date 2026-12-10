import { cva } from "class-variance-authority";
import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type ComponentRef,
  type ReactNode,
} from "react";
import {
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { CollapsibleChevron } from "@/components/ui/collapsible-section";
import { cn } from "@/core/utils";
import { useTheme } from "@/hooks/use-theme";

/**
 * shadcn `trace` ported to React Native — the building block for reasoning,
 * tool calls, sources, plan steps and more:
 *
 * Trace
 * └── TraceLine
 *     ├── TraceIcon        (before the title it names the action;
 *     │                     after it, it is the indicator)
 *     ├── TraceTitle       (truncates, shimmers while `running`)
 *     └── TraceDescription (secondary text, never truncates)
 *
 * Wrap the line in `TraceCollapsible` to show more detail when it expands:
 *
 * Trace
 * └── TraceCollapsible
 *     ├── TraceCollapsibleTrigger  (a Pressable wrapping a TraceLine,
 *     │                             with the chevron appended)
 *     └── TraceCollapsibleContent  (muted detail, e.g. a small CodeBlock)
 *
 * `TraceLine` is always the line. To make a line do something, wrap it in that
 * thing's trigger — a collapsible trigger, a link or a dialog trigger.
 */

export type TraceStatus = "running" | "error" | "pending";

type TraceLineContextValue = {
  status: TraceStatus | undefined;
};

const TraceLineContext = createContext<TraceLineContextValue>({
  status: undefined,
});

export type TraceProps = ComponentPropsWithoutRef<typeof View> & {
  children?: ReactNode;
  className?: string;
};

/** A list of rows. */
export const Trace = forwardRef<ComponentRef<typeof View>, TraceProps>(
  ({ children, className, ...props }, ref) => {
    return (
      <View
        ref={ref}
        className={cn("flex-col gap-0.5", className)}
        {...props}
      >
        {children}
      </View>
    );
  },
);

Trace.displayName = "Trace";

const traceTitleVariants = cva("font-sans text-base", {
  variants: {
    status: {
      none: "text-foreground dark:text-foreground-dark",
      running: "text-foreground dark:text-foreground-dark",
      error: "text-destructive dark:text-destructive-dark",
      pending: "text-muted-foreground dark:text-muted-foreground-dark",
    },
  },
  defaultVariants: {
    status: "none",
  },
});

export type TraceLineProps = ComponentPropsWithoutRef<typeof View> & {
  /** The state of the work the line reports. */
  status?: TraceStatus;
  className?: string;
};

/**
 * One line: an icon and a title. It is a plain view — wrap it in a trigger or
 * a link to make it do something. Wrap the children's title copy as a
 * sentence that says what happened, like "Edited trace.tsx".
 */
export const TraceLine = forwardRef<ComponentRef<typeof View>, TraceLineProps>(
  ({ children, className, status, ...props }, ref) => {
    return (
      <TraceLineContext.Provider value={{ status }}>
        <View
          ref={ref}
          className={cn("min-w-0 shrink flex-row flex-nowrap items-center gap-1.5", className)}
          {...props}
        >
          {children}
        </View>
      </TraceLineContext.Provider>
    );
  },
);

TraceLine.displayName = "TraceLine";

export type TraceIconProps = ComponentPropsWithoutRef<typeof View> & {
  className?: string;
};

/**
 * A decorative icon slot, hidden from assistive tech: `TraceTitle` is the
 * accessible name.
 */
export const TraceIcon = forwardRef<ComponentRef<typeof View>, TraceIconProps>(
  ({ className, ...props }, ref) => {
    return (
      <View
        ref={ref}
        accessibilityElementsHidden
        aria-hidden
        className={cn("shrink-0 items-center justify-center", className)}
        {...props}
      />
    );
  },
);

TraceIcon.displayName = "TraceIcon";

export type TraceTitleProps = ComponentPropsWithoutRef<typeof Text> & {
  className?: string;
};

/** One sentence on one line. It truncates and sweeps a highlight while it runs. */
export const TraceTitle = forwardRef<
  ComponentRef<typeof Text>,
  TraceTitleProps
>(({ children, className, ...props }, ref) => {
  const { status } = useContext(TraceLineContext);
  const running = status === "running";
  const reduceMotion = useReducedMotion();
  const [width, setWidth] = useState(0);

  const handleLayout = (event: LayoutChangeEvent) => {
    const next = Math.round(event.nativeEvent.layout.width);
    setWidth((current) => (current === next ? current : next));
  };

  return (
    <View className="relative min-w-0 flex-shrink" onLayout={running ? handleLayout : undefined}>
      <Text
        ref={ref}
        className={cn(
          traceTitleVariants({ status: status ?? "none" }),
          // Not `flex-1`: the title keeps its own width so the chevron sits
          // right after it instead of being pushed to the far end of the row.
          // It still shrinks (and truncates) when the title is long.
          "min-w-0 flex-shrink",
          className,
        )}
        numberOfLines={1}
        {...props}
      >
        {children}
      </Text>
      {running && !reduceMotion && width > 0 ? (
        <ShimmerSweep width={width}>{children}</ShimmerSweep>
      ) : null}
    </View>
  );
});

TraceTitle.displayName = "TraceTitle";

const SHIMMER_BAND = 64;
const SHIMMER_DURATION = 1500;

/**
 * A moving highlight, ChatGPT-style: a narrow window of the title painted in
 * the foreground color slides across the muted base text. The copy sits in a
 * clipped band and is translated back so it stays aligned with the base text.
 */
function ShimmerSweep({
  children,
  width,
}: {
  children: ReactNode;
  width: number;
}) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = 0;
    progress.value = withRepeat(
      withTiming(1, {
        duration: SHIMMER_DURATION,
        easing: Easing.inOut(Easing.ease),
      }),
      -1,
      false,
    );

    return () => {
      cancelAnimation(progress);
    };
  }, [progress]);

  const travel = width + SHIMMER_BAND * 2;
  // Start off the left edge, sweep past the right edge, then repeat.
  const windowStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -SHIMMER_BAND + travel * progress.value }],
  }));
  const copyStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: SHIMMER_BAND - travel * progress.value }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        {
          bottom: 0,
          left: 0,
          overflow: "hidden",
          position: "absolute",
          top: 0,
          width: SHIMMER_BAND,
        },
        windowStyle,
      ]}
    >
      <Animated.View
        style={[
          { left: 0, position: "absolute", top: 0, width },
          copyStyle,
        ]}
      >
        <Text
          accessibilityElementsHidden
          aria-hidden
          className={cn(traceTitleVariants({ status: "none" }), "min-w-0 flex-shrink")}
          numberOfLines={1}
        >
          {children}
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

export type TraceDescriptionProps = ComponentPropsWithoutRef<
  typeof Text
> & {
  className?: string;
};

/** Secondary text after the title, such as a count or a duration. */
export const TraceDescription = forwardRef<
  ComponentRef<typeof Text>,
  TraceDescriptionProps
>(({ className, ...props }, ref) => {
  return (
    <Text
      ref={ref}
      className={cn(
        "flex-shrink font-sans text-xs text-muted-foreground dark:text-muted-foreground-dark",
        className,
      )}
      {...props}
    />
  );
});

TraceDescription.displayName = "TraceDescription";

// —─── Collapsible row ──────────────────────────────────────────────────────

export type TraceCollapsibleProps = ComponentPropsWithoutRef<typeof View> & {
  children?: ReactNode;
  /** Start open. */
  defaultOpen?: boolean;
  className?: string;
  /** Controlled open state. Pass it with `onOpenChange`. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/** A row that expands. Controlled (`open` + `onOpenChange`) or uncontrolled. */
export const TraceCollapsible = forwardRef<
  ComponentRef<typeof View>,
  TraceCollapsibleProps
>(function TraceCollapsibleImpl(
  {
    children,
    className,
    defaultOpen = false,
    open,
    onOpenChange,
    ...props
  },
  ref,
) {
  const controlled = open !== undefined;
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isExpanded = controlled ? open : internalOpen;

  const setOpen = (next: boolean) => {
    if (!controlled) {
      setInternalOpen(next);
    }
    onOpenChange?.(next);
  };

  return (
    <TraceOpenContext.Provider value={{ expanded: isExpanded, setOpen }}>
      <View
        ref={ref}
        className={cn("flex-col gap-0.5", className)}
        {...props}
      >
        {children}
      </View>
    </TraceOpenContext.Provider>
  );
});

type TraceOpenContextValue = {
  expanded: boolean;
  setOpen: (open: boolean) => void;
};

const TraceOpenContext = createContext<TraceOpenContextValue>({
  expanded: false,
  setOpen: () => {},
});

export type TraceCollapsibleTriggerProps = ComponentPropsWithoutRef<
  typeof Pressable
> & {
  children?: ReactNode;
  /** Chevron tint; defaults to the secondary text color. */
  chevronColor?: string;
  /** Show the chevron after the row. Defaults to true. */
  showChevron?: boolean;
  className?: string;
};

/**
 * The button that opens and closes the row. Put a `TraceLine` inside it. It
 * adds a chevron after the line.
 */
export const TraceCollapsibleTrigger = forwardRef<
  ComponentRef<typeof Pressable>,
  TraceCollapsibleTriggerProps
>(function TraceCollapsibleTriggerImpl(
  { chevronColor, children, className, showChevron = true, ...props },
  ref,
) {
  const theme = useTheme();
  const { expanded, setOpen } = useContext(TraceOpenContext);

  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      className={cn("min-w-0 max-w-full flex-row flex-nowrap items-center gap-1.5", className)}
      onPress={() => {
        setOpen(!expanded);
      }}
      style={({ pressed }) => (pressed ? { opacity: 0.72 } : null)}
      {...props}
    >
      {children}
      {showChevron ? (
        <CollapsibleChevron
          color={chevronColor ?? theme.textSecondary}
          expanded={expanded}
        />
      ) : null}
    </Pressable>
  );
});

export type TraceCollapsibleContentProps = ComponentPropsWithoutRef<
  typeof View
> & {
  children?: ReactNode;
  /** Keep the detail mounted while closed, so nested rows keep their state. */
  keepMounted?: boolean;
  className?: string;
};

/** The detail of a row that expands, muted beneath the row it explains. */
export const TraceCollapsibleContent = forwardRef<
  ComponentRef<typeof View>,
  TraceCollapsibleContentProps
>(function TraceCollapsibleContentImpl(
  { children, keepMounted = false, className, ...props },
  ref,
) {
  const { expanded } = useContext(TraceOpenContext);
  const reduceMotion = useReducedMotion();
  const [rendered, setRendered] = useState(expanded);
  const [contentHeight, setContentHeight] = useState(0);
  const renderedRef = useRef(expanded);
  const contentHeightRef = useRef(0);
  // True between pressing open and the first measurement, so that transition
  // is animated while later growth (streamed text) resizes instantly.
  const openingRef = useRef(false);
  const height = useSharedValue(0);
  const fade = useSharedValue(expanded ? 1 : 0);
  const measuredStyle = useAnimatedStyle(() => ({ height: height.value }));
  const fadeStyle = useAnimatedStyle(() => ({ opacity: fade.value }));

  const show = useCallback((next: boolean) => {
    renderedRef.current = next;
    setRendered(next);
  }, []);

  // Mount on open, animate the measured height, and unmount after collapsing.
  useEffect(() => {
    cancelAnimation(height);
    cancelAnimation(fade);

    if (expanded) {
      openingRef.current = true;
      show(true);
      return;
    }

    if (!renderedRef.current) {
      return;
    }

    if (reduceMotion || contentHeightRef.current === 0) {
      height.value = 0;
      fade.value = 0;
      show(false);
      return;
    }

    fade.value = withTiming(0, { duration: 120 });
    height.value = withTiming(
      0,
      { duration: 190, easing: Easing.inOut(Easing.quad) },
      (finished) => {
        if (!finished || keepMounted) {
          return;
        }
        runOnJS(show)(false);
      },
    );
  }, [expanded, reduceMotion, keepMounted, height, fade, show]);

  // Animate the first open; streamed growth jumps so text never lags behind.
  useEffect(() => {
    if (!expanded || contentHeight === 0) {
      return;
    }

    if (openingRef.current) {
      openingRef.current = false;
      if (reduceMotion) {
        height.value = contentHeight;
        fade.value = 1;
      } else {
        height.value = withTiming(contentHeight, {
          duration: 210,
          easing: Easing.out(Easing.cubic),
        });
        fade.value = withTiming(1, { duration: 160 });
      }
      return;
    }

    height.value = contentHeight;
  }, [contentHeight, expanded, reduceMotion, height, fade]);

  if (!rendered) {
    return null;
  }

  const hidden = !expanded;

  return (
    <Animated.View
      ref={ref}
      pointerEvents={expanded ? "auto" : "none"}
      style={[measuredStyle, fadeStyle, styles.clip]}
      {...props}
    >
      <View
        accessibilityElementsHidden={hidden}
        aria-hidden={hidden}
        className={cn("gap-1.5", className)}
        importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
        onLayout={(event) => {
          const next = Math.round(event.nativeEvent.layout.height);
          if (next === contentHeightRef.current) {
            return;
          }
          contentHeightRef.current = next;
          setContentHeight(next);
        }}
        style={styles.measured}
      >
        {children}
      </View>
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  clip: { overflow: "hidden" },
  // Yoga gives an auto-height child a computed height of 0 while the animated
  // parent is still at 0, so the detail would measure itself as empty. Taking
  // it out of flow (absolute, full width) lets it report its natural height,
  // which is what the open animation needs.
  measured: { left: 0, position: "absolute", right: 0, top: 0 },
});
