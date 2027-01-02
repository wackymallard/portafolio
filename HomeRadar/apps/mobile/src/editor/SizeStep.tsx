import { formatSize, resizeDrawnFloor } from "@homeradar/core";
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { Button } from "@/components/Button";
import { Card } from "@/components/Card";
import { LengthInput } from "@/components/LengthInput";
import { Txt } from "@/components/Txt";
import { EditorCanvas } from "./EditorCanvas";
import { EditorLayout, editorStyles, errorMessage, type StepContext } from "./ui";

/** The measured outline of a floor drawn without a picture. */
export function SizeStep({ ctx, onDone, footer }: { ctx: StepContext; onDone(): void; footer: ReactNode }) {
  const { floor, units } = ctx;
  const [widthMm, setWidthMm] = useState(floor.widthMm);
  const [heightMm, setHeightMm] = useState(floor.heightMm);
  const [error, setError] = useState<string | null>(null);

  const apply = async () => {
    try {
      const next = resizeDrawnFloor(floor, widthMm, heightMm);
      setError(null);
      await ctx.save(next);
      onDone();
    } catch (e) {
      setError(errorMessage(e, "Couldn't change the floor's size."));
    }
  };

  return (
    <EditorLayout
      tabs={ctx.tabs}
      error={error}
      canvas={
        <EditorCanvas
          floor={floor}
          width={ctx.canvas.width}
          height={ctx.canvas.height}
          units={units}
          darken={ctx.darken}
          showSizes
          accessibilityLabel={`Floor outline, ${formatSize(floor.widthMm, floor.heightMm, units)}.`}
          testID="plan-canvas"
        />
      }
    >
      <Card>
        <Txt variant="heading">Floor size</Txt>
        <Txt muted>
          The space you draw rooms in: measure the outside of the house on this floor, at its widest (left to right) and
          deepest (front to back). Rooms must fit inside. Now: {formatSize(floor.widthMm, floor.heightMm, units)}.
        </Txt>
        <View style={editorStyles.fieldRow} key={`${units}-${floor.widthMm}-${floor.heightMm}`}>
          <Txt variant="label" style={editorStyles.fieldLabel}>
            Width
          </Txt>
          <LengthInput units={units} initialMm={floor.widthMm} onChangeMm={setWidthMm} label="Floor width" testID="floor-width" />
        </View>
        <View style={editorStyles.fieldRow} key={`${units}-${floor.heightMm}-${floor.widthMm}-d`}>
          <Txt variant="label" style={editorStyles.fieldLabel}>
            Depth
          </Txt>
          <LengthInput units={units} initialMm={floor.heightMm} onChangeMm={setHeightMm} label="Floor depth" testID="floor-depth" />
        </View>
        <View style={editorStyles.buttonRow}>
          <Button label="Save size" icon="checkmark" compact onPress={apply} testID="save-size" />
          <Button label="Next: draw rooms" kind="ghost" compact onPress={onDone} />
        </View>
      </Card>
      {footer}
    </EditorLayout>
  );
}
