package fr.n55.dashboard;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public final class ConfirmedCodesTest {
    private static void test(String input, String... expected) throws Exception {
        List<String> got = ConfirmedCodes.parse(input);
        if (!got.equals(List.of(expected))) throw new AssertionError(got.toString());
    }

    private static void invalid(String input) throws Exception {
        try {
            ConfirmedCodes.parse(input);
            throw new AssertionError("Unexpected successful reading: "+input);
        } catch (ElmReader.ProtocolError expected) { }
    }

    private static void multiFrameWrap() throws Exception {
        // Counted message with enough synthetic DTCs to wrap the 4-bit sequence.
        List<String> expected = new ArrayList<>();
        StringBuilder payload = new StringBuilder("433C");
        for (int i=1;i<=60;i++) {
            String value = String.format(Locale.ROOT,"%04X",i);
            payload.append(value);
            expected.add("P"+value);
        }
        StringBuilder frames = new StringBuilder("7E8107A").append(payload.substring(0,12));
        int seq = 1;
        for (int i=12;i<payload.length();i+=14) {
            frames.append("\r7E82").append(Integer.toHexString(seq++ % 16));
            frames.append(payload,i,Math.min(payload.length(),i+14));
        }
        test(frames.toString(),expected.toArray(new String[0]));
        invalid(frames.toString().replace("7E820","7E821"));
    }

    private static void session() throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        ElmReader.Listener listener = new ElmReader.Listener() {
            @Override public void beginExchange() {}
            @Override public void sample(String name,double value) { throw new AssertionError("Mixed modes"); }
        };
        String input = "ELM327 v2.2>OK>OK>OK>OK>OK>03\r7E8 04 43 01 04 20\r>";
        ElmReader reader = new ElmReader(new ByteArrayInputStream(input.getBytes(StandardCharsets.US_ASCII)),output,listener);
        if (!reader.readCodes().equals(List.of("P0420"))) throw new AssertionError("DTC result");
        String sent = output.toString(StandardCharsets.US_ASCII);
        if (!sent.equals("ATI\rATD\rATM0\rATTP6\rATCAF1\rATH1\r03\r")) throw new AssertionError(sent);
        output.reset();
        Thread.currentThread().interrupt();
        try { reader.readCodes(); throw new AssertionError("Cancellation ignored"); }
        catch (InterruptedException expected) { if (output.size()!=0) throw new AssertionError("Late write"); }
        finally { Thread.interrupted(); }
    }

    public static void main(String[] args) throws Exception {
        test("7E8 02 43 00");
        test("7E8 02 43 00 FF FF FF FF FF");
        test("03\rSEARCHING...\r7E9 04 43 01 02 01\n7e8 04 43 01 03 01","P0301");
        test("7E8 03 7F 03 78\r7E8 06 43 02 01 33 D0 16 00","P0133","U1016");
        test("7E8 10 08 43 03 03 01 01 71\r7E8 21 04 20","P0301","P0171","P0420");
        test("7E8 10 0A 43 04 03 01 40 02\r7E9 02 43 00\r7E8 21 80 AF D0 16 AA AA AA",
            "P0301","C0002","B00AF","U1016");
        multiFrameWrap();
        for (String bad : List.of("","03","NO DATA","7E9 02 43 00","7E9034","7E8037F0378",
                "7E8037F0331","7E804430101","7E80443010000","7E806430201330133",
                "7E80447010301","7E8024301","7E80443000301","7E8044301E00Z",
                "7E8024300\r7E8024300","7E803430000","7E8 10 08 43 03 03 01 01 71",
                "7E81008430303010171\r7E8220420","7E81008430303010171\r7E821042011",
                "7E81007430303010171\r7E82104","7E8100843030301\r7E8210420",
                "7E81201430303010171\r7E8210420","7E8210420","7E8024300\rNODATA")) invalid(bad);
        session();
        System.out.println("OK — service 03 unique, 4 familles, zéro explicite, ISO-TP, séquence et annulation");
    }
}
