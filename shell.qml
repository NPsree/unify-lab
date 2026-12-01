import Quickshell
import QtQuick
import QtMultimedia

// An isolated Quickshell playground. No changes to your Black Rose shell.
ShellRoot {
    FloatingWindow {
        id: lab
        title: "Glass Lab"
        implicitWidth: 1800
        implicitHeight: 900
        color: "transparent"

        // Everything here is a controlled test scene, not the actual desktop.
        // Only this Item is copied into the texture sampled by the shader.
        Rectangle {
            id: scene
            anchors.fill: parent
            visible: true

            gradient: Gradient {
                GradientStop { position: 0.0; color: "#101b35" }
                GradientStop { position: 0.50; color: "#38203c" }
                GradientStop { position: 1.0; color: "#0b2533" }
            }

            // Video {
            //     id: testVideo
            //     visible: true
            //     anchors.fill: parent

            //     source: Qt.resolvedUrl("assets/test2.mp4")

            //     fillMode: VideoOutput.PreserveAspectCrop
            //     loops: MediaPlayer.Infinite
            //     muted: true

            //     z: 100

            //     Component.onCompleted: play()
            // }

            Image {
                visible: true
                anchors.fill: parent
                source: Qt.resolvedUrl("assets/test.jpg")
                fillMode: Image.PreserveAspectCrop
                smooth: true
                z: 10
            }

            Repeater {
                model: Math.ceil(scene.width / 14) + 1
                Rectangle {
                    visible: true
                    x: index * 14
                    width: 1
                    height: scene.height
                    color: '#c9efff'
                    opacity: 1.0
                }
            }

            Repeater {
                model: Math.ceil(scene.height / 14) + 1
                Rectangle {
                    visible: true
                    y: index * 14
                    width: scene.width
                    height: 1
                    color: '#c9efff'
                    opacity: 1.0
                }
            }

            Rectangle {
                visible: true
                x: scene.width * 0.08
                y: scene.height * 0.27
                width: scene.width * 0.18
                height: scene.height * 0.46
                radius: 22
                color: "#b33955"
            }

            Rectangle {
                visible: true
                x: scene.width * 0.73
                y: scene.height * 0.16
                width: scene.width * 0.16
                height: scene.height * 0.68
                radius: 22
                color: "#168aaa"
            }

            Text {
                visible: true
                anchors.centerIn: parent
                text: "OPTICAL TEST"
                font.family: "Space Grotesk"
                font.pixelSize: Math.max(30, scene.width * 0.067)
                font.bold: true
                color: "#dff7ff"
                opacity: 0.94
            }
        }

        // Environment map for the glass and metal shaders to sample.
        Image {
            id: environmentTexture
            source: Qt.resolvedUrl("assets/back.jpg") //unify-studio-env.png
            visible: false
            smooth: true
            mipmap: true
            layer.wrapMode: ShaderEffectSource.RepeatHorizontally
        }

        // Captures the test scene without including the glass itself.
        // Keeping the full scene available permits sampling beyond the card.
        ShaderEffectSource {
            id: sceneTexture
            sourceItem: scene
            live: true
            visible: false
        }


        Item {
            id: glass
            anchors.centerIn: parent

            width: Math.min(600, lab.width)
            height: Math.min(600, lab.height)

            property real edgeBlend: 3.
            property real lensScale: Math.sqrt((width * height) / (500.0 * 300.0))

            // Optical / geometric parameters
            property real refractiveIndex: 1.5
            property real backgroundGap: 50 //* lensScale
            property real dispersion: 0.03
            property real disp_power: 3
            property int colours: 6
            property real blurStrength: .3
            property real blurPower: 7.5
            property real blurScale: 1.0
            property real blurOffset: 1.0 * lensScale

            // Polynomial surface parameters
            property real n_x: 4
            property real n_y: 4
            property real n_z: 2
            property real amplitude: .47 //* lensScale
            property real amp_w: 3.0
            property real amp_d: 4.25
            property real v_wave: 170 * lensScale
            property real rate_exp: 0.7
            property real c_w: 0.0012 / (lensScale * lensScale)
            property real c_d: 0.0015 / (lensScale * lensScale)
            property real d_w: 0.52739
            property real d_d: 13.3
            property real n_r: 1
            property real c_o: 0.//34
            property real c_f: 0.74
            property real x_r: 250.64
            property real y_r: -290
            // property real t_t: 0.0
            // property real t_d: 0.0
            // property real t_w: 0.0
            property bool releasePending: false
            property real t_1: 0.0
            property real t_2: 0.0
            property real t_i: 0.0
            property real t_m: 0.2
            property real t_e: 6
            property real t_c: 0


            property real progress: 0.0

            property real t_d: Math.min(progress, t_m)
            property real t_w: Math.max(progress - t_m, 0.0)

            property real clockTime: 0.0
            property real timeScale: 1.5

            property int nextRippleSlot: 0
            property int pressedRippleSlot: -1

            property vector4d ripple0: Qt.vector4d(0, 0, -1, -1)
            property vector4d ripple1: Qt.vector4d(0, 0, -1, -1)
            property vector4d ripple2: Qt.vector4d(0, 0, -1, -1)
            property vector4d ripple3: Qt.vector4d(0, 0, -1, -1)

            function getRipple(i) {
                switch (i) {
                    case 0: return ripple0;
                    case 1: return ripple1;
                    case 2: return ripple2;
                    default: return ripple3;
                }
            }

            function setRipple(i, value) {
                switch (i) {
                    case 0: ripple0 = value; break;
                    case 1: ripple1 = value; break;
                    case 2: ripple2 = value; break;
                    case 3: ripple3 = value; break;
                }
            }

            function moveRipple(i, x, y) {
                const r = getRipple(i);
                setRipple(i, Qt.vector4d(x, y, r.z, r.w));
            }

            FrameAnimation {
                id: rippleClock
                running: true

                onTriggered: {
                    glass.clockTime = elapsedTime;
                }
            }

            property real a: glass.width * 0.31
            property real g: glass.height * 0.31
            property real b: 40.0 * lensScale //40.0

            property real c: 0
            property real t: 0

            // NumberAnimation{
            //     id: angle

            //     target: glass
            //     property: "t"

            //     from: 0.0
            //     to: 2 * 3.14159265

            //     duration: 3000

            //     loops: Animation.Infinite

            //     easing.type: Easing.Linear
            //     running: true
            // }

            property real d: -1.0
            property real l: -1.7 * c
            property real f: 1.67

            // Glass absorption
            property vector4d tintParams: Qt.vector4d(
                1.0, 0.0, 0.7, 0.0000003 / (lensScale * lensScale * lensScale)
            )

            // Ambience
            property real environmentStrength: 2.0

            // Intersection solver
            property int maxIterations: 14
            property int solverMode: 0

            // Metallic optical parameters
            property real metalMu: 1.0
            property real metalDispersion: .0
            property vector3d metalReflectance: Qt.vector3d(.8, 0.1, .5)

            // Visualization
            property int debugMode: 5

            ShaderEffect {
                anchors.fill: parent

                property var source: sceneTexture
                // property var source: blurBaseTex
                property var blur1: kawase1Tex
                property var blur2: kawase2Tex
                property var blur3: kawase3Tex
                property var blur4: kawase4Tex
                property var environmentMap: environmentTexture


                property vector2d panelSize: Qt.vector2d(
                    width, height
                )

                property real edgeBlend: glass.edgeBlend

                // Optical properties
                property real mu: glass.refractiveIndex
                property real backgroundGap: glass.backgroundGap
                property real dispersion: glass.dispersion
                property real disp_power: glass. disp_power
                property int colours: glass.colours
                property real blurStrength: glass.blurStrength
                property real blurPower: glass.blurPower
                property real blurScale: glass.blurScale

                // Polynomial surface parameters
                property real n_x: glass.n_x
                property real n_y: glass.n_y
                property real n_z: glass.n_z
                property real a: glass.a
                property real g: glass.g
                property real b: glass.b

                // Deformation parameters
                property real c: glass.c
                property real t: glass.t
                property real d: glass.d
                property real l: glass.l
                property real f: glass.f

                // Ripple parameters
                property real amplitude: glass.amplitude
                property real amp_w: glass.amp_w
                property real amp_d: glass.amp_d
                property real v_wave: glass.v_wave
                property real rate_exp: glass.rate_exp
                property real c_w: glass.c_w
                property real c_d: glass.c_d
                property real d_w: glass.d_w
                property real d_d: glass.d_d
                property real n_r: glass.n_r
                property real c_o: glass.c_o
                property real c_f: glass.c_f
                property real x_r: glass.x_r
                property real y_r: glass.y_r
                // property real t_t: glass.t_t
                property real t_d: glass.t_d
                property real t_w: glass.t_w
                property real clockTime: glass.clockTime
                property real timeScale: glass.timeScale
                property real t_i: glass.t_i
                property real t_m: glass.t_m
                property real t_e: glass.t_e
                property vector4d ripple0: glass.ripple0
                property vector4d ripple1: glass.ripple1
                property vector4d ripple2: glass.ripple2
                property vector4d ripple3: glass.ripple3

                // Absorption Parameters
                property vector4d tintParams: glass.tintParams

                // Ambience
                property real environmentStrength: glass.environmentStrength

                // Intersection solver
                property int maxIterations: glass.maxIterations
                property int solverMode: glass.solverMode

                // Metallic optical parameters
                property real metalMu: glass.metalMu
                property real metalDispersion: glass.metalDispersion
                property vector3d metalReflectance: glass.metalReflectance

                // Visualization
                property int debugMode: glass.debugMode

                // Background texture mapping
                property vector4d sourceRect: Qt.vector4d(
                    glass.x / scene.width,
                    glass.y / scene.height,
                    glass.width / scene.width,
                    glass.height / scene.height
                )

                fragmentShader: Qt.resolvedUrl(
                    "shaders/glass.frag.qsb"
                )
            }


            MouseArea {
                id: mouseArea
                anchors.fill: parent
                acceptedButtons: Qt.LeftButton

                onPressed: function(mouse) {
                    const i = glass.nextRippleSlot;

                    glass.nextRippleSlot = (i + 1) % 4;
                    glass.pressedRippleSlot = i;

                    glass.setRipple(i, Qt.vector4d(
                        mouse.x - glass.width * 0.5,
                        mouse.y - glass.height * 0.5,
                        glass.clockTime,
                        -1.0
                    ));
                }

                onPositionChanged: function(mouse) {
                    const i = glass.pressedRippleSlot;

                    if (!pressed || i < 0)
                        return;

                    glass.moveRipple(
                        i,
                        mouse.x - glass.width * 0.5,
                        mouse.y - glass.height * 0.5
                    );
                }

                onReleased: function(mouse) {
                    const i = glass.pressedRippleSlot;

                    if (i < 0)
                        return;

                    const r = glass.getRipple(i);

                    glass.setRipple(i, Qt.vector4d(
                        mouse.x - glass.width * 0.5,
                        mouse.y - glass.height * 0.5,
                        r.z,
                        glass.clockTime
                    ));

                    glass.pressedRippleSlot = -1;
                }

                onCanceled: {
                    if (glass.pressedRippleSlot >= 0) {
                        const i = glass.pressedRippleSlot;
                        const r = glass.getRipple(i);

                        glass.setRipple(i, Qt.vector4d(
                            r.x, r.y, r.z, glass.clockTime
                        ));

                        glass.pressedRippleSlot = -1;
                    }
                }
            }


            // MouseArea {
            //     id: mouseArea
            //     anchors.fill: parent
            //     acceptedButtons: Qt.LeftButton

            //     onPressed: function(mouse) {
            //         rippleAnim.stop();

            //         glass.x_r = mouse.x - glass.width * 0.5;
            //         glass.y_r = mouse.y - glass.height * 0.5;

            //         glass.progress = glass.t_i;
            //         glass.animFrom = glass.t_i;

            //         rippleAnim.restart();
            //     }

            //     onPositionChanged: function(mouse) {
            //         if (!pressed)
            //             return;

            //         glass.x_r = mouse.x - glass.width * 0.5;
            //         glass.y_r = mouse.y - glass.height * 0.5;
            //     }

            //     onReleased: function(mouse) {
            //         glass.x_r = mouse.x - glass.width * 0.5;
            //         glass.y_r = mouse.y - glass.height * 0.5;

            //         if (rippleAnim.paused)
            //             rippleAnim.resume();
            //     }

            // }


        }

        Item {
            id: blurPipeline

            x: 0
            y: 0
            width: scene.width
            height: scene.height

            // Keep the container active for offscreen rendering.
            visible: true

            property size captureSize: Qt.size(
                Math.max(1, Math.round(scene.width * glass.blurScale)),
                Math.max(1, Math.round(scene.height * glass.blurScale))
            )

            // ========================================================
            // PASS 1
            // ========================================================

            ShaderEffect {
                id: kawase1
                anchors.fill: parent
                visible: false

                property var source: sceneTexture

                property vector2d panelSize: Qt.vector2d(
                    blurPipeline.captureSize.width,
                    blurPipeline.captureSize.height
                )

                property real offset: glass.blurOffset

                fragmentShader: Qt.resolvedUrl(
                    "shaders/kawase-pass.frag.qsb"
                )
            }

            ShaderEffectSource {
                id: kawase1Tex
                sourceItem: kawase1
                live: true
                hideSource: true
                visible: false
                smooth: true
                textureSize: blurPipeline.captureSize
            }

            // ========================================================
            // PASS 2
            // ========================================================

            ShaderEffect {
                id: kawase2
                anchors.fill: parent
                visible: false

                property var source: kawase1Tex

                property vector2d panelSize: Qt.vector2d(
                    blurPipeline.captureSize.width,
                    blurPipeline.captureSize.height
                )

                property real offset: glass.blurOffset

                fragmentShader: Qt.resolvedUrl(
                    "shaders/kawase-pass.frag.qsb"
                )
            }

            ShaderEffectSource {
                id: kawase2Tex
                sourceItem: kawase2
                live: true
                hideSource: true
                visible: false
                smooth: true
                textureSize: blurPipeline.captureSize
            }

            // ========================================================
            // PASS 3
            // ========================================================

            ShaderEffect {
                id: kawase3
                anchors.fill: parent
                visible: false

                property var source: kawase2Tex

                property vector2d panelSize: Qt.vector2d(
                    blurPipeline.captureSize.width,
                    blurPipeline.captureSize.height
                )

                property real offset: glass.blurOffset

                fragmentShader: Qt.resolvedUrl(
                    "shaders/kawase-pass.frag.qsb"
                )
            }

            ShaderEffectSource {
                id: kawase3Tex
                sourceItem: kawase3
                live: true
                hideSource: true
                visible: false
                smooth: true
                textureSize: blurPipeline.captureSize
            }

            // ========================================================
            // PASS 4
            // ========================================================

            ShaderEffect {
                id: kawase4
                anchors.fill: parent
                visible: false

                property var source: kawase3Tex

                property vector2d panelSize: Qt.vector2d(
                    blurPipeline.captureSize.width,
                    blurPipeline.captureSize.height
                )

                property real offset: glass.blurOffset

                fragmentShader: Qt.resolvedUrl(
                    "shaders/kawase-pass.frag.qsb"
                )
            }

            ShaderEffectSource {
                id: kawase4Tex
                sourceItem: kawase4
                live: true
                hideSource: true
                visible: false
                smooth: true
                textureSize: blurPipeline.captureSize
            }
        }

        Text {
            visible: false
            anchors.left: parent.left
            anchors.top: parent.top
            anchors.margins: 22
            text: "GLASS LAB  /  SHADER PLAYGROUND"
            color: "#f2f7ff"
            font.family: "Space Grotesk"
            font.pixelSize: 14
            font.bold: true
        }

        Text {
            visible: false
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.bottom: parent.bottom
            anchors.bottomMargin: 18
            text: "Resize the window • Change cornerRadius in shell.qml • Edit shaders/glass.frag"
            color: "#d4e5f7"
            font.pixelSize: 12
        }
    }
}
