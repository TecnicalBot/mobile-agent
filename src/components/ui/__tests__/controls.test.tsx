import { createRequire } from "node:module";
import { createElement, type ReactNode } from "react";
import type {
  ActivityIndicatorProps,
  GestureResponderEvent,
  PressableProps,
  TextInputProps,
} from "react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SearchBox } from "@/components/shared/search-box";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// Server rendering exercises initial React renders without a native renderer.
const { renderToStaticMarkup } = createRequire(import.meta.url)("react-dom/server") as {
  renderToStaticMarkup: (node: ReactNode) => string;
};
const native = vi.hoisted(() => ({
  pressables: [] as PressableProps[],
  indicators: [] as ActivityIndicatorProps[],
  inputs: [] as TextInputProps[],
  theme: { background: "#ffffff", text: "#111111", textSecondary: "#777777" },
}));

vi.mock("react-native", () => ({
  Pressable: (props: PressableProps) => {
    native.pressables.push(props);
    return typeof props.children === "function" ? null : props.children;
  },
  ActivityIndicator: (props: ActivityIndicatorProps) => {
    native.indicators.push(props);
    return null;
  },
  TextInput: (props: TextInputProps) => {
    native.inputs.push(props);
    return null;
  },
  Text: ({ children }: { children?: ReactNode }) => createElement("span", null, children),
  View: ({ children }: { children?: ReactNode }) => children,
  Modal: ({ children }: { children?: ReactNode }) => children,
  ScrollView: ({ children }: { children?: ReactNode }) => children,
  useWindowDimensions: () => ({ width: 400, height: 800 }),
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("lucide-react-native", () => ({
  Check: () => null,
  ChevronDown: () => null,
  X: () => null,
}));
vi.mock("expo-symbols", () => ({ SymbolView: () => null }));
vi.mock("@/hooks/use-theme", () => ({ useTheme: () => native.theme }));

beforeEach(() => {
  native.pressables.length = 0;
  native.indicators.length = 0;
  native.inputs.length = 0;
});

describe("shared controls", () => {
  it("uses the contrasting spinner color for the default button variant", () => {
    renderToStaticMarkup(<Button loading>Save</Button>);
    expect(native.indicators[0].color).toBe(native.theme.background);
    expect(native.pressables[0].disabled).toBe(true);
    expect(native.pressables[0].accessibilityState).toEqual({
      disabled: true,
      busy: true,
    });
  });

  it("preserves caller accessibility state while reporting loading and disabled", () => {
    renderToStaticMarkup(
      <Button accessibilityState={{ selected: true, disabled: false, busy: false }} loading />,
    );
    expect(native.pressables[0].accessibilityState).toEqual({
      selected: true,
      disabled: true,
      busy: true,
    });
  });

  it("expands compact button targets but respects explicit hit slop", () => {
    renderToStaticMarkup(<Button size="icon-xs" />);
    expect(native.pressables[0].hitSlop).toBe(6);
    renderToStaticMarkup(<Button size="icon-xs" hitSlop={0} />);
    expect(native.pressables[1].hitSlop).toBe(0);
  });

  it("makes an unlabeled checkbox's touch target at least 44 points", () => {
    renderToStaticMarkup(<Checkbox checked={false} onCheckedChange={vi.fn()} />);
    expect(native.pressables[0].hitSlop).toBe(12);
    expect(native.pressables[0].accessibilityState).toEqual({
      checked: false,
      disabled: false,
    });
  });

  it("uses search keyboard defaults and clears a controlled query", () => {
    const onChangeText = vi.fn();
    renderToStaticMarkup(<SearchBox value="query" onChangeText={onChangeText} />);
    expect(native.inputs[0]).toMatchObject({
      autoCapitalize: "none",
      autoCorrect: false,
      returnKeyType: "search",
    });
    native.pressables[0].onPress?.({} as GestureResponderEvent);
    expect(onChangeText).toHaveBeenCalledWith("");
  });

  it("allows callers to override search defaults", () => {
    renderToStaticMarkup(<SearchBox autoCapitalize="words" autoCorrect returnKeyType="done" />);
    expect(native.inputs[0]).toMatchObject({
      autoCapitalize: "words",
      autoCorrect: true,
      returnKeyType: "done",
    });
  });

  it("disables search editing and clearing while an action is in progress", () => {
    renderToStaticMarkup(<SearchBox disabled value="query" />);
    expect(native.inputs[0].editable).toBe(false);
    expect(native.pressables).toHaveLength(0);
  });
});

describe("select initial values", () => {
  function renderSelect(value?: string) {
    return renderToStaticMarkup(
      <Select value={value}>
        <SelectTrigger><SelectValue placeholder="Choose" /></SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <>
              <SelectItem label="Readable label" value="internal-id">Label</SelectItem>
              <SelectItem label="No restriction" value="">Empty value</SelectItem>
              <SelectItem value="plain">Plain label</SelectItem>
            </>
          </SelectGroup>
        </SelectContent>
      </Select>,
    );
  }

  it("shows the selected label before the dropdown has ever opened", () => {
    expect(renderSelect("internal-id")).toBe("<span>Readable label</span>");
  });

  it("supports options whose value is the empty string", () => {
    expect(renderSelect("")).toBe("<span>No restriction</span>");
  });

  it("infers labels from primitive item children", () => {
    expect(renderSelect("plain")).toBe("<span>Plain label</span>");
  });

  it("uses the placeholder only when there is no selection", () => {
    expect(renderSelect()).toBe("<span>Choose</span>");
    expect(renderSelect("dynamic-value")).toBe("<span>dynamic-value</span>");
  });

  it("keeps slotted triggers disabled even when the child requests otherwise", () => {
    const onOpenChange = vi.fn();
    const onPress = vi.fn();
    renderToStaticMarkup(
      <Select disabled onOpenChange={onOpenChange}>
        <SelectTrigger asChild>
          <Button disabled={false} onPress={onPress}>Choose</Button>
        </SelectTrigger>
      </Select>,
    );
    expect(native.pressables[0].disabled).toBe(true);
    native.pressables[0].onPress?.({} as GestureResponderEvent);
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(onPress).not.toHaveBeenCalled();
  });
});
