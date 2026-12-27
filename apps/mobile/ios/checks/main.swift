// Checks of the logic that needs no device, run by scripts/build-ios.mjs and on Linux:
//   swiftc App/App/FileNames.swift checks/main.swift -o /tmp/checks && /tmp/checks
import Foundation

func expect(_ name: String?, _ expected: String) {
    let actual = FileNames.safe(name)
    guard actual == expected else {
        print("FileNames.safe(\(name ?? "nil")) is \(actual), expected \(expected)")
        exit(1)
    }
}

expect("../../databases/a.lernpaket", "a.lernpaket")
expect("C:\\x\\a.apkg", "a.apkg")
expect("..", "datei")
expect("x/", "datei")
expect("", "datei")
expect(nil, "datei")
expect("SAA und BPR (Probe).lernpaket", "SAA und BPR (Probe).lernpaket")
expect("Äffchen: Übung?.apkg", "Äffchen_ Übung_.apkg")
expect("a\r\nb.apkg", "a__b.apkg")
expect(String(repeating: "x", count: 300) + ".colpkg", String(repeating: "x", count: 113) + ".colpkg")
print("checks passed")
