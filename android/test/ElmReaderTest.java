package fr.n55.dashboard;

import com.sun.source.util.JavacTask;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import javax.tools.Diagnostic;
import javax.tools.DiagnosticCollector;
import javax.tools.JavaCompiler;
import javax.tools.JavaFileObject;
import javax.tools.StandardJavaFileManager;
import javax.tools.ToolProvider;
import javax.xml.parsers.DocumentBuilderFactory;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;
import static fr.n55.dashboard.ElmReader.Query.*;

public final class ElmReaderTest {
    private static void check(boolean ok, String label) {
        if (!ok) throw new AssertionError(label);
    }

    private static void expectBad(String response) throws Exception {
        try {
            ElmReader.parse(RPM,response);
            throw new AssertionError("Unexpected frame accepted: " + response);
        } catch (ElmReader.ProtocolError expected) { }
    }

    private static void decoding() throws Exception {
        check(ElmReader.parse(RPM,"010C\r7E9 04 41 0C 0F A0\r7e8 04 41 0c 1a f8 00 00 00\r") == 6904, "ECU");
        check(RPM.decode(6904) == 1726, "rpm");
        check(COOLANT.decode(130) == 90 && OIL.decode(144) == 104 && IAT.decode(30) == -10, "°C");
        check(MAP.decode(176)==1.76 && AMBIENT.decode(98)==0.98 && SPEED.decode(42)==42, "SI");
        check(ElmReader.parse(FIRST,"7E8064100FFFFFFFF00") == 0xffffffffL, "unsigned support mask");
        check(ElmReader.parse(RPM,"NO DATA")==null, "no data");
        check(ElmReader.parse(RPM,"7E8037F0131")==null, "unsupported");
        check(ElmReader.parse(RPM,"7E8037F0178\r7E804410C1234")==0x1234, "pending");
        for (String bad : List.of("7E9 04 41 0C 1A F8","410C1234","7E804410D1234","7E803410C1234",
                "7E804410C1234\r7E804410C0000","7E804410C12GG","7E804410C12","7E804410C123400","STOPPED")) {
            expectBad(bad);
        }
        System.out.println("OK — conversions, masques, adresse, taille, PID, réponses en attente ou refusées");
    }

    private static final class Recorder extends ByteArrayOutputStream implements ElmReader.Listener {
        final List<String> samples = new ArrayList<>();
        final List<Long> times = new ArrayList<>();
        public void sample(String name, double value) { samples.add(name+"="+value); }
        public void beginExchange() { times.add(System.nanoTime()); }
        String written() { return new String(toByteArray(),StandardCharsets.US_ASCII); }
        void run(String fixture) throws Exception {
            new ElmReader(new ByteArrayInputStream(fixture.getBytes(StandardCharsets.US_ASCII)),this,this).run();
        }
    }

    private static void transport() throws Exception {
        Recorder r = new Recorder();
        String fixture = "ATI\rELM327 v2.2\r>ATD\rOK\r>OK>OK>OK>OK>" +
                "7E8 06 41 00 08 3A 00 01 00>7E806412000002001>7E806414000000010>" +
                "7E8 03 41 05 82>7E803415C90>7E804410C1AF8>7E803410D2A>7E803410F1E>7E803413362>7E803410BB0>";
        try { r.run(fixture); throw new AssertionError("Did not stop at EOF"); }
        catch (EOFException expected) { }
        check(r.written().equals("ATI\rATD\rATM0\rATTP6\rATCAF1\rATH1\r0100\r0120\r0140\r0105\r015C\r010C\r010D\r010F\r0133\r010B\r0105\r"),r.written());
        check(r.samples.equals(List.of("coolant=90.0","oil=104.0","rpm=1726.0","speed=42.0",
                "iat=-10.0","ambient=0.98","map=1.76")),r.samples.toString());
        for (int i=1;i<r.times.size();i++) check(r.times.get(i)-r.times.get(i-1)>=320000000L,"Interval");
        Recorder bad = new Recorder();
        try { bad.run("Other>"); throw new AssertionError("Not a reader"); }
        catch (ElmReader.ProtocolError expected) { check("ATI\r".equals(bad.written()),"Not ELM"); }
        Recorder huge = new Recorder();
        try { huge.run("x".repeat(2050)); throw new AssertionError("Oversized"); }
        catch (ElmReader.ProtocolError expected) { check(huge.samples.isEmpty(),"Too much data"); }
        Recorder stopped = new Recorder();
        Thread.currentThread().interrupt();
        try { stopped.run(fixture); throw new AssertionError("Cancelled"); }
        catch (InterruptedException expected) { check(stopped.written().isEmpty(),"Late request"); }
        finally { Thread.interrupted(); }
        System.out.println("OK — séquence ELM simulée, sept mesures, intervalle ≥ 320 ms, interruption et limites");
    }

    // Syntax-only review. Android's SDK and Gradle are still required to build the APK.
    private static void verifySources() throws Exception {
        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        DiagnosticCollector<JavaFileObject> errors = new DiagnosticCollector<>();
        try (StandardJavaFileManager manager = compiler.getStandardFileManager(errors,Locale.ROOT,StandardCharsets.UTF_8)) {
            JavacTask syntax = (JavacTask) compiler.getTask(null,manager,errors,
                Arrays.asList("-proc:none","-source","17"),null,
                manager.getJavaFileObjects("app/src/main/java/fr/n55/dashboard/MainActivity.java"));
            syntax.parse();
            for (Diagnostic<?> d : errors.getDiagnostics()) check(d.getKind()!=Diagnostic.Kind.ERROR,d.toString());
        }
        var xml = DocumentBuilderFactory.newInstance().newDocumentBuilder();
        var manifest = xml.parse("app/src/main/AndroidManifest.xml");
        NodeList permissions = manifest.getElementsByTagName("uses-permission");
        check(permissions.getLength() == 1 && ((Element)permissions.item(0)).getAttribute("android:name")
            .equals("android.permission.BLUETOOTH_CONNECT"),"Permissions");
        xml.parse("app/src/main/res/drawable/n55_icon.xml");
        System.out.println("OK — syntaxe de l’activité Java, XML et permission unique BLUETOOTH_CONNECT");
    }

    public static void main(String[] args) throws Exception {
        verifySources();
        decoding();
        transport();
    }
}
