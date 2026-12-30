## Headless touch regression. Skip login, map loading and networking.
extends SceneTree

class TouchClient extends "res://scripts/main.gd":
	func _ready() -> void:
		stick_draw = Control.new()
		add_child(stick_draw)
		in_game = true

func touch(game: TouchClient, index: int, fraction: float) -> void:
	var event := InputEventScreenTouch.new()
	event.pressed = true
	event.index = index
	event.position = Vector2(root.get_visible_rect().size.x * fraction, 100)
	game._unhandled_input(event)

func _initialize() -> void:
	var game := TouchClient.new()
	game.process_mode = Node.PROCESS_MODE_DISABLED
	root.add_child(game)
	await process_frame
	touch(game, 1, 0.25)
	touch(game, 2, 0.75)
	touch(game, 3, 0.8)
	if game.stick_id != 1 or game.look_id != 2:
		push_error("Extra touch stole movement or camera control")
		quit(1)
		return
	game.firing = true
	game.aiming = true
	game.stick_vec = Vector2.ONE
	game._notification(MainLoop.NOTIFICATION_APPLICATION_FOCUS_OUT)
	if game.stick_id != -1 or game.look_id != -1 or game.firing or game.aiming or game.stick_vec != Vector2.ZERO:
		push_error("Held inputs survived focus loss")
		quit(1)
		return
	print("PASS multitouch and focus loss")
	quit()
