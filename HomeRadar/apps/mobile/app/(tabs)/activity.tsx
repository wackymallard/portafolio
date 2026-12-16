import { EmptyState } from "@/components/EmptyState";
import { Screen } from "@/components/Screen";
import { Txt } from "@/components/Txt";

export default function ActivityScreen() {
  return (
    <Screen>
      <Txt variant="title">Activity</Txt>
      <EmptyState
        icon="time-outline"
        title="History is on its way"
        body="A room-by-room timeline for each person is coming. It will be stored on your bridge at home, not in the cloud."
      />
    </Screen>
  );
}
