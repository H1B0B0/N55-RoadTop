package fr.n55.dashboard;

import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

/** Strict ELM327 reader for ISO 15765-4 CAN, 11-bit / 500 kbit/s.
 *  No arbitrary command, address or PID is supplied by the page. */
final class ElmReader {
    private static final long INTERVAL = TimeUnit.MILLISECONDS.toNanos(320);
    private static final String[] SETUP = {"ATD", "ATM0", "ATTP6", "ATCAF1", "ATH1"};

    enum Query {
        FIRST("0100"), SECOND("0120"), THIRD("0140"),
        COOLANT("0105", "coolant", 1, 1, -40),
        OIL("015C", "oil", 1, 1, -40),
        RPM("010C", "rpm", 2, 4, 0),
        SPEED("010D", "speed", 1, 1, 0),
        IAT("010F", "iat", 1, 1, -40),
        AMBIENT("0133", "ambient", 1, 100, 0),
        MAP("010B", "map", 1, 100, 0);

        final String request, key;
        final int pid, width, divisor, offset;
        Query(String request) { this(request, null, 4, 1, 0); }
        Query(String request, String key, int width, int divisor, int offset) {
            this.request = request; this.key = key; this.width = width;
            this.divisor = divisor; this.offset = offset;
            pid = Integer.parseInt(request.substring(2), 16);
        }
        double decode(long raw) { return (double) raw / divisor + offset; }
    }

    interface Listener {
        void beginExchange();
        void sample(String key, double value);
    }

    static final class ProtocolError extends IOException {
        private static final long serialVersionUID = 1L;
        ProtocolError(String message) { super(message); }
    }

    private final InputStream input;
    private final OutputStream output;
    private final Listener listener;
    private long previous;
    private boolean sent;

    ElmReader(InputStream input, OutputStream output, Listener listener) {
        this.input = input;
        this.output = output;
        this.listener = listener;
    }

    private String exchange(String command) throws IOException, InterruptedException {
        // Count from the end of the last write, including adapter setup.
        if (sent) {
            long remaining;
            while ((remaining = INTERVAL - (System.nanoTime() - previous)) > 0) {
                TimeUnit.NANOSECONDS.sleep(remaining);
            }
        }
        if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
        listener.beginExchange();
        output.write((command + "\r").getBytes(StandardCharsets.US_ASCII));
        output.flush();
        previous = System.nanoTime();
        sent = true;
        StringBuilder text = new StringBuilder();
        while (text.length() < 2048) {
            if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
            int b = input.read();
            if (b < 0) throw new EOFException();
            if (b == '>') return text.toString().toUpperCase(Locale.ROOT);
            text.append((char) b);
        }
        throw new ProtocolError("Réponse Vgate trop longue. Lecture arrêtée.");
    }

    // Only the engine ECU (7E8) is accepted. ISO-TP length includes service and PID.
    // Other ECUs, CAN padding, command echo and a pending reply are not sensor values.
    static Long parse(Query q, String response) throws ProtocolError {
        Long result = null;
        for (String line : response.toUpperCase(Locale.ROOT).split("[\r\n]+")) {
            String s = line.replace(" ", "").replace("\t", "");
            if (s.isEmpty() || s.equals(q.request) || s.equals("SEARCHING...")) continue;
            if (s.matches("7E[9A-F][0-9A-F]+")) continue;
            if (s.equals("NODATA") && result == null) return null;
            if (!s.startsWith("7E8")) throw new ProtocolError("Réponse Vgate inattendue.");
            if (s.startsWith("7E8037F01") && s.length() >= 11) {
                String code = s.substring(9,11);
                if (code.equals("78")) continue;
                if (code.equals("12") || code.equals("31")) return null;
                throw new ProtocolError("Le calculateur a refusé la lecture OBD.");
            }
            int end = 9 + q.width * 2;
            if (!s.startsWith("41" + q.request.substring(2), 5)
                    || (s.length() != end && s.length() != 19)
                    || !s.matches("[0-9A-F]+") || Integer.parseInt(s.substring(3,5),16) != q.width+2) {
                throw new ProtocolError("Trame OBD incorrecte. Lecture arrêtée.");
            }
            if (result != null) throw new ProtocolError("Deux réponses du moteur pour une seule lecture.");
            result = Long.parseLong(s.substring(9,end),16);
        }
        if (result == null) {
            throw new ProtocolError("Aucune réponse moteur valide. Vérifie le contact et le profil du Vgate.");
        }
        return result;
    }

    private void configure() throws IOException, InterruptedException {
        String identity = exchange("ATI").replaceAll("\\s","").replaceFirst("^ATI","");
        if (!identity.matches("(ELM32[79]|OBDLINK|STN[0-9]+|VGATE|VLINKER).*")) {
            throw new ProtocolError("Le périphérique ne répond pas comme un adaptateur OBD.");
        }
        for (String init : SETUP) {
            String answer = exchange(init).replaceAll("\\s", "");
            if (!answer.equals("OK") && !answer.equals(init+"OK")) {
                throw new ProtocolError("Le Vgate a refusé sa configuration de lecture.");
            }
        }
    }

    List<String> readCodes() throws IOException, InterruptedException {
        configure();
        return ConfirmedCodes.parse(exchange("03"));
    }

    void run() throws IOException, InterruptedException {
        configure();
        boolean[] supported = new boolean[97];
        for (Query q : new Query[] {Query.FIRST, Query.SECOND, Query.THIRD}) {
            if (q.pid != 0 && !supported[q.pid]) break;
            Long mask = parse(q, exchange(q.request));
            if (mask == null) break;
            for (int i=1; i<=32; i++) supported[q.pid+i] = (mask & (1L << (32-i))) != 0;
        }
        List<Query> active = new ArrayList<>();
        for (Query q : Query.values()) if (q.key != null && supported[q.pid]) active.add(q);
        while (!active.isEmpty()) {
            for (Iterator<Query> it = active.iterator(); it.hasNext();) {
                Query q = it.next();
                Long raw = parse(q, exchange(q.request));
                if (raw == null) it.remove();
                else listener.sample(q.key, q.decode(raw));
            }
        }
        throw new ProtocolError("Aucune des mesures demandées n’est disponible en mode OBD 01.");
    }
}
