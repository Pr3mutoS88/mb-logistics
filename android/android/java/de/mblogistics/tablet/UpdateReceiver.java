package de.mblogistics.tablet;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

/** Ergebnis einer Installation: Rückfrage von Android anzeigen oder Fehler an die Oberfläche melden. */
public class UpdateReceiver extends BroadcastReceiver {
    @Override
    @SuppressWarnings("deprecation")
    public void onReceive(Context context, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_SUCCESS) return; // die App wird dabei ohnehin beendet
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm == null) return;
            try {
                context.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (Exception e) {
                MainActivity.reportUpdate(Updater.state("fehler", "text", "Android konnte die Installation nicht öffnen."));
            }
            return;
        }
        String text;
        switch (status) {
            case PackageInstaller.STATUS_FAILURE_ABORTED: text = "Installation abgebrochen."; break;
            case PackageInstaller.STATUS_FAILURE_BLOCKED: text = "Android hat die Installation blockiert (Play Protect oder Geräteregel)."; break;
            case PackageInstaller.STATUS_FAILURE_STORAGE: text = "Zu wenig freier Speicher für das Update."; break;
            case PackageInstaller.STATUS_FAILURE_CONFLICT: text = "Das Update passt nicht zur installierten App (anderer Signaturschlüssel)."; break;
            default: text = "Android hat das Update nicht installiert.";
        }
        MainActivity.reportUpdate(Updater.state("fehler", "text", text + " Die App und deine Daten sind unverändert."));
    }
}
