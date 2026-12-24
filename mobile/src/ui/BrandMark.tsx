import React from "react";
import Svg, {
  Circle,
  ClipPath,
  Defs,
  G,
  LinearGradient,
  Path,
  Rect,
  Stop,
} from "react-native-svg";

/**
 * Iftiqad brand mark: a home pin with a radar blip on a teal tile.
 * Vector source of truth: design/brand/iftiqad-mark.svg (PNG exports live in mobile/assets).
 */
export function BrandMark({ size = 96 }: { size?: number }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 1024 1024"
      accessibilityLabel="Iftiqad"
    >
      <Defs>
        <LinearGradient
          id="ifBrandBg"
          x1="0"
          y1="0"
          x2="1024"
          y2="1024"
          gradientUnits="userSpaceOnUse"
        >
          <Stop offset="0" stopColor="#118078" />
          <Stop offset="1" stopColor="#0B645D" />
        </LinearGradient>
        <ClipPath id="ifBrandTile">
          <Rect width="1024" height="1024" rx="232" />
        </ClipPath>
      </Defs>
      <G clipPath="url(#ifBrandTile)">
        <Rect width="1024" height="1024" fill="url(#ifBrandBg)" />
        <Circle
          cx="512"
          cy="412"
          r="286"
          stroke="#FFFFFF"
          strokeOpacity={0.13}
          strokeWidth={10}
          fill="none"
        />
        <Circle
          cx="512"
          cy="412"
          r="406"
          stroke="#FFFFFF"
          strokeOpacity={0.09}
          strokeWidth={8}
          fill="none"
        />
        <Circle
          cx="512"
          cy="412"
          r="536"
          stroke="#FFFFFF"
          strokeOpacity={0.06}
          strokeWidth={8}
          fill="none"
        />
        <Path
          d="M512 214 C402 214 314 302 314 412 C314 554 512 812 512 812 C512 812 710 554 710 412 C710 302 622 214 512 214 Z M624 412 A112 112 0 1 0 400 412 A112 112 0 1 0 624 412 Z"
          fill="#FFFFFF"
          fillRule="evenodd"
        />
        <Circle cx="512" cy="412" r="50" fill="#F59E0B" />
      </G>
    </Svg>
  );
}
