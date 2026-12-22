package fr.n55.dashboard;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Service 03 on 11-bit CAN. One complete, counted engine reply or an error.
 *  No attempt to decode manufacturer diagnostics or non-CAN formats. */
final class ConfirmedCodes {
    private ConfirmedCodes() { }

    private static ElmReader.ProtocolError invalid() {
        return new ElmReader.ProtocolError("Réponse moteur incomplète ou ambiguë. Lecture des défauts impossible.");
    }

    private static void validateLength(String frame, int neededBytes) throws ElmReader.ProtocolError {
        // ELM can display all eight bytes, including unused padding.
        if (frame.length() != 2 * neededBytes && frame.length() != 16) throw invalid();
    }

    static List<String> parse(String text) throws ElmReader.ProtocolError {
        StringBuilder payload = new StringBuilder();
        int expectedBytes = 0, sequence = 1;
        for (String line : text.toUpperCase(Locale.ROOT).split("[\r\n]+")) {
            String s = line.replace(" ", "").replace("\t", "");
            if (s.isEmpty() || s.equals("03") || s.equals("SEARCHING...")) continue;
            if (s.equals("NODATA")) {
                throw new ElmReader.ProtocolError("Aucune réponse au service 03. Le nombre de défauts est inconnu.");
            }
            if (!s.matches("7E[89A-F](?:[0-9A-F]{2}){2,8}")) throw invalid();
            if (!s.startsWith("7E8")) continue;
            String frame = s.substring(3);
            int pci = Integer.parseInt(frame.substring(0,2),16);
            if (expectedBytes == 0) {
                if (pci > 0 && pci < 8) {
                    validateLength(frame, 1 + pci);
                    if (frame.startsWith("037F0378")) continue; // Waiting is not a valid result.
                    expectedBytes = pci;
                    payload.append(frame,2,2 + 2*pci);
                } else if ((pci >> 4) == 1) {
                    if (frame.length() != 16) throw invalid();
                    expectedBytes = Integer.parseInt(frame.substring(1,4),16);
                    if (expectedBytes < 8 || expectedBytes > 512) throw invalid();
                    payload.append(frame,4,16);
                } else throw invalid();
            } else {
                int remaining = expectedBytes - payload.length()/2;
                if (remaining <= 0 || pci != (0x20 | sequence)) throw invalid();
                int take = Math.min(7, remaining);
                validateLength(frame, 1 + take);
                payload.append(frame,2,2 + 2*take);
                sequence = (sequence + 1) & 15;
            }
        }
        if (expectedBytes < 2 || payload.length() != 2*expectedBytes
                || !payload.substring(0,2).equals("43")) throw invalid();
        int count = Integer.parseInt(payload.substring(2,4),16);
        if (expectedBytes != 2 + 2*count) throw invalid();
        Set<String> result = new LinkedHashSet<>();
        for (int i=4; i<payload.length(); i+=4) {
            int raw = Integer.parseInt(payload.substring(i,i+4),16);
            String dtc = String.format(Locale.ROOT,"%c%04X","PCBU".charAt(raw >>> 14),raw & 0x3fff);
            if (raw == 0 || !result.add(dtc)) throw invalid();
        }
        return new ArrayList<>(result);
    }
}
