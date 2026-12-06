# Run once as an operator, standing anywhere:  /function bve/setup
tickingarea add 0 200 0 20 200 0 bve_box
setworldspawn 0 201 0
# visitor box (x -6..6, z -6..6) + starter room (x 6..14, z -4..4)
fill -6 199 -6 14 207 6 quartz_block
fill -5 200 -5 5 206 5 air
fill -5 199 -5 5 199 5 white_concrete
fill 7 200 -3 13 206 3 air
fill 7 199 -3 13 199 3 white_concrete
# gate (glass until a member comes near)
fill 6 200 0 6 201 0 white_stained_glass
# lights
setblock 0 206 0 sea_lantern
setblock 10 206 0 sea_lantern
# starter chest and exit pad
setblock 10 200 0 chest
replaceitem block 10 200 0 slot.container 0 iron_sword
replaceitem block 10 200 0 slot.container 1 iron_pickaxe
replaceitem block 10 200 0 slot.container 2 iron_axe
replaceitem block 10 200 0 slot.container 3 iron_shovel
replaceitem block 10 200 0 slot.container 4 iron_helmet
replaceitem block 10 200 0 slot.container 5 iron_chestplate
replaceitem block 10 200 0 slot.container 6 iron_leggings
replaceitem block 10 200 0 slot.container 7 iron_boots
replaceitem block 10 200 0 slot.container 8 cooked_beef 32
replaceitem block 10 200 0 slot.container 9 torch 32
setblock 12 199 0 emerald_block
# welcome sign text (floating)
say BVE box built. Approve players with /tag <name> add bve_member
