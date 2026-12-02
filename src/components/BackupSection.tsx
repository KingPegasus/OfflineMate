import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { backUpNow, pickBackup, placeName } from "@/backup/backup-service";
import type { BackupEnvelope } from "@/backup/backup-format";
import { BACKUP_HELP, BackupSettingsDialog, Info, RestoreBackupDialog } from "@/components/BackupDialogs";
import { useBackupStore, type BackupSetup } from "@/stores/backup-store";
import { describeLastBackup } from "@/utils/backup-time";

/** "Google Drive, Downloads · weekly" */
function summaryLine(b: BackupSetup) {
  const places = [...new Set(b.places.map(placeName))].join(", ");
  return b.weekly ? `${places} · every week` : places;
}

/**
 * Settings → Backup. One backup: set it up once, then "Back up now" (or weekly backups) saves a new copy to every
 * place it's kept. Nothing watches the files afterwards; a backup that fails says so when you tap Back up now.
 * Restore is separate, because it's used on a new or reset phone, often before any backup is set up there.
 */
export function BackupSection({ onRestored }: { onRestored: () => void }) {
  const backup = useBackupStore((s) => s.backup);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [restoring, setRestoring] = useState<BackupEnvelope | null>(null);
  const [working, setWorking] = useState(false);

  const restore = async () => {
    const picked = await pickBackup();
    if (picked.status === "failed") Alert.alert("Can't restore this file", picked.message);
    if (picked.status === "picked") setRestoring(picked.envelope);
  };

  const backUp = async () => {
    setWorking(true);
    try {
      const run = await backUpNow();
      if (run.missingPassword) Alert.alert("Not backed up", "Set the backup password again in Backup settings.");
      else if (run.failed.length > 0)
        Alert.alert(
          run.saved.length > 0 ? `Not backed up to ${run.failed.join(", ")}` : "Not backed up",
          "The file may have been moved or deleted. In Backup settings, remove that place and add it again.",
        );
    } finally {
      setWorking(false);
    }
  };

  return (
    <>
      <Text style={styles.groupTitle}>Backup</Text>
      <View style={styles.group}>
        {backup ? (
          <>
            <View style={styles.status}>
              <Ionicons name="checkmark-circle" size={22} color={backup.lastBackupAt ? "#86efac" : "#6b7280"} />
              <View style={styles.statusText}>
                <Text style={styles.statusTitle}>
                  {backup.lastBackupAt ? `Backed up ${describeLastBackup(backup.lastBackupAt)}` : "Not backed up yet"}
                </Text>
                <Text style={styles.statusDetail} numberOfLines={1}>
                  {summaryLine(backup)}
                </Text>
              </View>
            </View>
            <Pressable style={[styles.primary, working && styles.primaryBusy]} onPress={() => void backUp()} disabled={working} accessibilityRole="button">
              {working ? <ActivityIndicator color="#f9fafb" /> : <Text style={styles.primaryText}>Back up now</Text>}
            </Pressable>
            <View style={styles.row}>
              <Text style={styles.link} onPress={() => setSettingsOpen(true)} accessibilityRole="button">
                Backup settings
              </Text>
            </View>
          </>
        ) : (
          <View style={styles.intro}>
            <View style={styles.introRow}>
              <Text style={styles.introText}>Keep a copy of your notes and chats, for example in Google Drive.</Text>
              <Info help={BACKUP_HELP.setUp} />
            </View>
            <Pressable style={styles.primary} onPress={() => setSettingsOpen(true)} accessibilityRole="button">
              <Text style={styles.primaryText}>Set up backup</Text>
            </Pressable>
          </View>
        )}
        <View style={styles.row}>
          <Text style={styles.link} onPress={() => void restore()} accessibilityRole="button">
            Restore from a backup
          </Text>
          <Info help={BACKUP_HELP.restore} />
        </View>
      </View>
      {settingsOpen ? <BackupSettingsDialog onClose={() => setSettingsOpen(false)} /> : null}
      {restoring ? (
        <RestoreBackupDialog
          envelope={restoring}
          onClose={(restored) => {
            setRestoring(null);
            if (restored) onRestored();
          }}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  groupTitle: { color: "#93c5fd", fontSize: 13, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.5, marginTop: 18, marginBottom: 8 },
  group: { backgroundColor: "#111827", borderRadius: 10, borderWidth: 1, borderColor: "#1f2937", paddingHorizontal: 12 },
  intro: { paddingVertical: 12, gap: 12 },
  introRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  introText: { flex: 1, color: "#cbd5e1", fontSize: 14, lineHeight: 20 },
  status: { flexDirection: "row", alignItems: "center", gap: 10, paddingTop: 14, paddingBottom: 12 },
  statusText: { flex: 1, gap: 2 },
  statusTitle: { color: "#e5e7eb", fontSize: 15, fontWeight: "700" },
  statusDetail: { color: "#9ca3af", fontSize: 13 },
  primary: { backgroundColor: "#2563eb", borderRadius: 10, minHeight: 48, alignItems: "center", justifyContent: "center", marginBottom: 12 },
  primaryBusy: { opacity: 0.7 },
  primaryText: { color: "#f9fafb", fontWeight: "700", fontSize: 15 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 52, borderTopWidth: 1, borderTopColor: "#1f2937" },
  link: { color: "#93c5fd", fontWeight: "600", flex: 1 },
});
