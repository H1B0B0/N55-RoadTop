package fr.n55.dashboard;

/** UI-thread gate for the two explicit app buttons. No caller-supplied URI,
 *  command, package name or data. A stopped reader still owns the adapter
 *  until its final close returns and the UI receives readerFinished(). */
final class Handoff {
    enum Target {
        BIMMERLINK("BimmerLink", "io.sgsoftware.bimmerlink"),
        MHD("MHD Flasher", "com.mhd.flasher.fseries");
        final String label, packageName;

        Target(String label, String packageName) {
            this.label = label;
            this.packageName = packageName;
        }

        boolean matches(String actualPackage) {
            return packageName.equals(actualPackage);
        }
    }

    interface Host {
        void launch(Target target);
        void handoffFailed(String message);
    }

    private final Host host;
    private boolean reading, launched, releaseFailed;
    private Target waiting;

    Handoff(Host host) { this.host = host; }

    boolean canRead() {
        return !reading && !launched && waiting == null && !releaseFailed;
    }

    boolean releaseFailed() { return releaseFailed; }
    boolean waitingForReader() { return waiting != null; }

    void readerStarted() {
        if (!canRead()) throw new IllegalStateException("Lecteur déjà occupé.");
        reading = true;
    }

    void readerFinished(boolean released) {
        reading = false;
        releaseFailed = !released;
        launchIfReady();
    }

    // Only the first button tap counts while the adapter is being released.
    void request(Target target) {
        if (waiting != null || launched) return;
        waiting = target;
        launchIfReady();
    }

    private void launchIfReady() {
        if (reading || waiting == null) return;
        Target target = waiting;
        waiting = null;
        if (releaseFailed) {
            host.handoffFailed("Fermeture Bluetooth non confirmée. Ferme N55 avant d’ouvrir " + target.label + ".");
            return;
        }
        launched = true;
        host.launch(target);
    }

    void cancel() {
        waiting = null;
        launched = false;
    }
}
