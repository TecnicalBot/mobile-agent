import { Image } from "expo-image";
import { Play } from "lucide-react-native";
import { View } from "react-native";

import { useTheme } from "@/hooks/use-theme";
import { useWorkspaceVideoThumbnail } from "@/hooks/use-workspace-video-thumbnail";

/**
 * Square video preview used by file rows and drawers: the first frame if it can
 * be extracted, always with a play badge so a clip reads the same way an image
 * thumbnail does. Falls back to a plain play glyph while the frame loads or if
 * the codec cannot be decoded.
 */
export function WorkspaceVideoThumbnail({
  size = 48,
  updatedAt,
  uri,
}: {
  size?: number;
  updatedAt?: string;
  uri: string;
}) {
  const theme = useTheme();
  const thumbnail = useWorkspaceVideoThumbnail(uri, updatedAt);
  const badgeSize = Math.max(20, Math.round(size * 0.42));
  const badgeIcon = Math.max(10, Math.round(size * 0.2));

  return (
    <View
      className="overflow-hidden rounded-card bg-secondary dark:bg-secondary-dark"
      style={{ height: size, width: size }}
    >
      {thumbnail ? (
        <Image
          cachePolicy="disk"
          contentFit="cover"
          recyclingKey={`${uri}:${updatedAt ?? ""}`}
          source={thumbnail}
          style={{ height: size, width: size }}
        />
      ) : (
        <View className="flex-1 items-center justify-center">
          <Play color={theme.textSecondary} size={Math.round(size * 0.36)} />
        </View>
      )}
      {thumbnail ? (
        <View
          pointerEvents="none"
          className="absolute inset-0 items-center justify-center"
        >
          <View
            className="items-center justify-center rounded-full bg-black/50"
            style={{ height: badgeSize, width: badgeSize }}
          >
            <Play color="#fff" fill="#fff" size={badgeIcon} />
          </View>
        </View>
      ) : null}
    </View>
  );
}
