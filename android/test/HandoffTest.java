package fr.n55.dashboard;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Element;
import static fr.n55.dashboard.Handoff.Target.BIMMERLINK;
import static fr.n55.dashboard.Handoff.Target.MHD;

public final class HandoffTest implements Handoff.Host {
    private final Handoff gate = new Handoff(this);
    private final List<String> opened = new ArrayList<>();
    private boolean missing;
    private int errors;

    @Override public void launch(Handoff.Target target) {
        if (missing) handoffFailed("Absente");
        else opened.add(target.packageName);
    }

    @Override public void handoffFailed(String message) {
        gate.cancel();
        errors++;
    }

    private static void check(boolean ok, String label) {
        if (!ok) throw new AssertionError(label);
    }

    private static void packages() throws Exception {
        Set<String> expected = Set.of("io.sgsoftware.bimmerlink", "com.mhd.flasher.fseries");
        var manifest = DocumentBuilderFactory.newInstance().newDocumentBuilder()
            .parse("app/src/main/AndroidManifest.xml");
        var query = (Element) manifest.getElementsByTagName("queries").item(0);
        var packages = query.getElementsByTagName("package");
        Set<String> actual = new HashSet<>();
        for (int i=0;i<packages.getLength();i++) actual.add(
            ((Element) packages.item(i)).getAttribute("android:name"));
        check(actual.equals(expected),"Visibility must be limited to BimmerLink and MHD");
        check(Handoff.Target.values().length == 2, "Two fixed shortcuts");
        check(BIMMERLINK.matches("io.sgsoftware.bimmerlink"), "BimmerLink package");
        check(MHD.matches("com.mhd.flasher.fseries"), "MHD package");
        check(!MHD.matches("com.mhd.flasher.fseries.fake") && !BIMMERLINK.matches(null),"Invalid destination");
    }

    private void releasesBeforeLaunch() {
        check(gate.canRead(), "Initially idle");
        gate.readerStarted();
        gate.request(BIMMERLINK);
        check(gate.waitingForReader(),"Arm close timeout");
        gate.request(MHD);
        check(opened.isEmpty() && !gate.canRead(), "Wait until the socket is closed");
        gate.readerFinished(true);
        check(!gate.waitingForReader(),"Clear close timeout");
        check(opened.equals(List.of(BIMMERLINK.packageName)),"Open only the requested shortcut");
        gate.request(BIMMERLINK);
        check(opened.size()==1 && !gate.canRead(), "No double launch or auto-restart");
        gate.cancel();
        check(gate.canRead(), "An explicit new reading is possible");
        gate.request(MHD);
        check(opened.equals(List.of(BIMMERLINK.packageName, MHD.packageName)), "Idle handoff");
        gate.cancel();
    }

    private void backgroundAndFailures() {
        gate.readerStarted();
        gate.request(MHD);
        gate.cancel();
        check(!gate.canRead(), "A cancelled switch must not free a busy adapter");
        gate.readerFinished(true);
        check(opened.isEmpty() && gate.canRead(), "No launch after leaving N55");
        missing = true;
        gate.request(MHD);
        check(errors==1 && gate.canRead(), "Unavailable app reports an error");
        missing = false;
        gate.readerStarted();
        gate.request(BIMMERLINK);
        gate.readerFinished(false);
        check(opened.isEmpty() && errors==2 && !gate.canRead(), "Unconfirmed release blocks opening");
        gate.request(MHD);
        check(errors==3 && opened.isEmpty(), "No launch following close failure");
    }

    public static void main(String[] args) throws Exception {
        packages();
        new HandoffTest().releasesBeforeLaunch();
        new HandoffTest().backgroundAndFailures();
        System.out.println("OK — BimmerLink et MHD, visibilité ciblée, fermeture préalable, double appui, annulation et échecs");
    }
}
