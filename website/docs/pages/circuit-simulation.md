# Build, simulate and debug

Use a known circuit to separate a compiler problem from a wiring or sensor problem. Start with **Library → Templates → Distance alarm** for this walkthrough.

## Build the sketch

1. Open **Code** and select `main.ino`. Compare the pin constants with the [wiring map](/docs/circuit-wiring).
2. Choose **Run** or press [[F5]]. The first build may require a download for the selected target. Allow it to finish and inspect **Build** for progress.
3. If a build fails, open **Build**. Select the first diagnostic with a file and line number. Review the full compiler output for the first error, including a missing header or an incompatible library.
4. Copy the diagnostic or insert it into the agent prompt. Review the proposed change and rerun the program.

## Verify the distance alarm

Select the sensor and change its input in **Properties → While it runs**. Wait for the next printout in **Serial** after each change. Try both sides of the threshold and the boundary itself.

| Distance | Expected behavior in the sample |
| --- | --- |
| 80 cm | Alarm silent |
| 50 cm | Threshold boundary. Compare the measured value with the sketch’s less-than check |
| 35 cm | Intermittent beeps |
| 15 cm | Shorter pauses between beeps |

Use **Plotter** to compare numeric readings over time. While paused, inputs can change but the program must resume to take a new sample. Choose **Stop** to edit the wiring. Run again after changing the sketch.

## When values differ

Check the units, sampling interval, pin and conversion formula. For example, **Plant keeper** uses a simulated soil condition. The capacitive sensor converts it to voltage and the board reads an ADC value. Check the dry and wet calibration values and the direction of the conversion before comparing a printed percentage to the slider. Previous lines in Serial retain the earlier readings.

## Know what was tested

Some boards use compatibility modes and some parts only support wiring. A successful build establishes that the sketch compiled for that target. Test the input changes, output pins and timing separately. For example, the RP2040 simulation does not reproduce Pico W wireless networking.

> Run the active circuit at 80, 35 and 15 cm. Report each input, the observed Serial reading and the buzzer state. If the toolchain is unavailable, include the build message and mark the run untested.
